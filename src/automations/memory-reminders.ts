import type { Pool, PoolClient, Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import type { ConsumedEvent } from "../lib/events/consume";
import { notify } from "../lib/notifications/notifications";
import { addDays, localDate } from "../lib/time";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../ai/gateway";
import { bookingJsonSchema, bookingResultSchema, bookingSystemPrompt, bookingUserContent } from "../ai/prompts/booking";
import { ideaJsonSchema, ideaResultSchema, ideaSystemPrompt, ideaUserContent } from "../ai/prompts/monthly-idea";
import { journalJsonSchema, journalResultSchema, journalSystemPrompt, journalUserContent } from "../ai/prompts/travel-journal";
import { frameJsonSchema, frameResultSchema, frameSystemPrompt, frameUserContent } from "../ai/prompts/year-frame";
import { createProposal } from "../domains/assistant/proposals";
import { listOccurrences } from "../domains/calendar/events";
import { htmlToText, stripQuotedReply } from "../domains/mail/html";
import { getMailDetail } from "../domains/mail/inbox";
import { senderLabel } from "../domains/mail/message";
import { listGoals, listMedals } from "../domains/sport/goals";
import { medalLabel } from "../domains/sport/progress";
import { listBucket } from "../domains/halloffame/bucket";
import { pendingBookingReads, proposeFileBooking, queueBookingRead, recordBookingRead } from "../domains/halloffame/bookings";
import { monthLabel, seasonOf, ticketLabel } from "../domains/halloffame/format";
import { evaluateLifeGoals, listLifeGoals } from "../domains/halloffame/goals";
import { fallbackIdea, getMonthlyIdea, ideaCandidates, saveMonthlyIdea } from "../domains/halloffame/ideas";
import { getYearRecap, saveYearRecap, yearStats } from "../domains/halloffame/recap";
import { listTickets } from "../domains/halloffame/tickets";
import { awardTrophy, filmTrophy, listTrophies, trophyForEvent, TROPHY_EVENTS, type TrophyAward } from "../domains/halloffame/trophies";
import { FILM_MILESTONES } from "../domains/streameo/format";
import { filmMilestoneDays } from "../domains/streameo/watch";
import { immichEnabled } from "../domains/travel/photos";
import { countryName } from "../domains/travel/countries";
import { hasJournalMaterial, journalFacts, saveJournalDraft, tripsAwaitingJournal } from "../domains/travel/journal";
import { listPlaces, visitedCountries } from "../domains/travel/places";
import { recordTripVisits, tripsWithUnrecordedVisits } from "../domains/travel/trips";

/**
 * Automatisations du lot 6 « Mémoire de vie » (catalogue : catalog.ts ;
 * câblage : builtin.ts ; ADR 0030 et 0031).
 *
 * Ce qui part chez Claude : le texte d'un mail de réservation (Haiku, sans
 * outil), les faits d'un voyage fini (Sonnet), les lignes de la bucket list
 * (Haiku), les chiffres de l'année (Sonnet). Jamais une photo, un montant au
 * centime près ni une donnée de santé. Les journaux disent ce qui s'est
 * passé sans contenu ; les notifications restent dans SYLAS.
 */

/** Un trophée plus ancien (historique importé) est rangé sans notification. */
export const TROPHY_NOTIFY_DAYS = 7;
/** Un mail « billet » plus ancien (archive relue au branchement d'un compte) n'est pas lu. */
export const BOOKING_MAX_AGE_DAYS = 30;
/** Sans photos relues après la fin du voyage, le carnet attend Immich au plus quelques jours. */
export const JOURNAL_WAIT_FOR_PHOTOS_DAYS = 3;

// ── Réservation → tout se range ──────────────────────────────────────────

/** Dans la transaction du moteur : un mail trié « billet » (récent) est mis en file de lecture. */
export async function queueBookingFromEvent(client: PoolClient, event: ConsumedEvent, now: Date): Promise<boolean> {
  if (event.type !== "mail.triaged" || event.payload.type !== "billet" || !event.itemId) return false;
  const mail = await getMailDetail(client, event.itemId);
  if (!mail || mail.receivedAt.getTime() < now.getTime() - BOOKING_MAX_AGE_DAYS * 86_400_000) return false;
  return queueBookingRead(client, event.itemId);
}

export type BookingRun = { proposed: string[]; notBooking: number; failed: number; waiting: number };

/**
 * Lit les mails en file avec Claude Haiku et en fait des propositions. Sans
 * clé ou au plafond du mois, tout reste en file (rien n'est perdu).
 */
export async function readBookings(pool: Pool, ai: AiDeps, actor: Actor, dryRun: boolean): Promise<BookingRun> {
  const pending = await pendingBookingReads(pool, 10);
  const run: BookingRun = { proposed: [], notBooking: 0, failed: 0, waiting: pending.length };
  if (dryRun) return run;
  run.waiting = 0;
  for (const mailItemId of pending) {
    const mail = await getMailDetail(pool, mailItemId);
    if (!mail) {
      await recordBookingRead(pool, mailItemId, { status: "failed", error: "mail introuvable" }, actor);
      run.failed++;
      continue;
    }
    const body = mail.bodyText?.trim() ? stripQuotedReply(mail.bodyText) : mail.bodyHtml ? htmlToText(mail.bodyHtml) : "";
    try {
      const { value, response } = await callClaudeJson(
        pool,
        ai,
        {
          purpose: "reservations",
          system: bookingSystemPrompt(),
          messages: [
            {
              role: "user",
              content: bookingUserContent({
                receivedOn: localDate(mail.receivedAt),
                from: senderLabel(mail.from),
                subject: mail.subject,
                attachments: mail.attachments.filter((a) => !a.inline).map((a) => a.filename),
                body,
              }),
            },
          ],
          jsonSchema: bookingJsonSchema(),
          maxTokens: 800,
          actor,
          itemId: mailItemId,
        },
        (raw) => bookingResultSchema.parse(raw),
      );
      const model = response.model;
      const payload = await proposeFileBooking(pool, mailItemId, value);
      if (!payload) {
        await recordBookingRead(pool, mailItemId, { status: "not_booking", extracted: value, model }, actor);
        run.notBooking++;
        continue;
      }
      const proposal = await createProposal(pool, { kind: "file_booking", payload, source: "automation" }, actor, { notify: true });
      await recordBookingRead(pool, mailItemId, { status: "proposed", extracted: value, proposalId: proposal.id, model }, actor);
      run.proposed.push(mailItemId);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        // Pas de clé ou plafond atteint : on réessaiera au prochain passage, sans compter d'essai.
        run.waiting = pending.length - run.proposed.length - run.notBooking - run.failed;
        break;
      }
      const message = error instanceof AiCallError ? error.message : "lecture impossible";
      await recordBookingRead(pool, mailItemId, { status: "retry", error: message }, actor);
      run.failed++;
    }
  }
  return run;
}

// ── Trophées automatiques ────────────────────────────────────────────────

const recent = (day: string, today: string) => day >= addDays(today, -TROPHY_NOTIFY_DAYS) && day <= today;

async function announce(db: Queryable, award: TrophyAward, trophyId: string, today: string, actor: Actor): Promise<void> {
  // Les records, médailles et objectifs de sport sont déjà annoncés par le module Sport (lot 5).
  if (award.category === "sport" || !recent(award.earnedOn, today)) return;
  await notify(db, {
    level: "success",
    title: `Nouveau trophée : ${award.title}`.slice(0, 200),
    href: `/hall-of-fame#trophee-${trophyId}`,
    itemId: trophyId,
    source: actor,
    dedupeKey: `trophee-${award.code}`,
  });
}

/** Dans la transaction du moteur : un événement qui fait gagner un trophée (null : rien de nouveau). */
export async function trophyFromEvent(
  client: PoolClient,
  event: ConsumedEvent,
  actor: Actor,
  today: string,
  dryRun: boolean,
): Promise<{ award: TrophyAward; trophyId: string | null } | null> {
  if (!(TROPHY_EVENTS as readonly string[]).includes(event.type)) return null;
  const award = await trophyForEvent(client, event);
  if (!award) return null;
  if (dryRun) return { award, trophyId: null };
  const { id, created } = await awardTrophy(client, award, actor);
  if (!created) return null;
  await announce(client, award, id, today, actor);
  return { award, trophyId: id };
}

export type TrophySweep = { visits: number; goals: number; awarded: string[] };

/**
 * Passage quotidien : visites des voyages commencés (pins de la carte),
 * objectifs de l'année atteints, puis rattrapage de tout trophée manqué
 * (règle coupée un temps, événement provoqué par cette règle elle-même).
 */
export async function trophySweep(pool: Pool, actor: Actor, today: string, dryRun: boolean): Promise<TrophySweep> {
  const sweep: TrophySweep = { visits: 0, goals: 0, awarded: [] };
  const trips = await tripsWithUnrecordedVisits(pool, today);
  if (dryRun) {
    sweep.visits = trips.length;
    sweep.goals = (await listLifeGoals(pool, {}, today)).filter((g) => g.status === "active" && g.value >= g.target).length;
  } else {
    for (const tripId of trips) {
      await recordTripVisits(pool, tripId, actor, today);
      sweep.visits++;
    }
    sweep.goals = (await evaluateLifeGoals(pool, actor, today)).length;
  }
  // Tous les codes, retirés compris : un trophée qu'Alex a retiré ne revient pas.
  const takenCodes = new Set(
    (await pool.query<{ code: string }>(`SELECT code FROM trophies WHERE code IS NOT NULL`)).rows.map((r) => r.code),
  );
  const missing: TrophyAward[] = [];
  const firstPlace = new Map((await listPlaces(pool, { visitedOnly: true })).map((p) => [p.countryCode, p] as const));
  for (const country of await visitedCountries(pool)) {
    const place = firstPlace.get(country.code);
    missing.push({
      code: `pays-${country.code.toLowerCase()}`,
      category: "voyage",
      title: `Nouveau pays : ${countryName(country.code)}`,
      earnedOn: country.firstVisitedOn,
      sourceItemId: place?.id ?? null,
    });
  }
  for (const goal of await listLifeGoals(pool, {}, today)) {
    if (goal.status === "achieved" && goal.achievedOn) {
      missing.push({
        code: `objectif-${goal.id}`,
        category: "objectif",
        title: `Objectif atteint : ${goal.title}`,
        earnedOn: goal.achievedOn,
        sourceItemId: goal.id,
      });
    }
  }
  for (const line of await listBucket(pool)) {
    // Une ligne cochée dans Notion avant l'import n'a pas de jour : ce n'est pas un trophée d'aujourd'hui.
    if (line.done && line.doneOn) {
      missing.push({
        code: `bucket-${line.id}`,
        category: "bucket",
        title: `Bucket list : ${line.title}`,
        earnedOn: line.doneOn,
        sourceItemId: line.id,
      });
    }
  }
  for (const medal of await listMedals(pool)) {
    missing.push({
      code: `medaille-${medal.code}`,
      category: "sport",
      title: `Médaille : ${medalLabel(medal.code)}`,
      earnedOn: localDate(medal.earnedAt),
      sourceItemId: medal.itemId,
    });
  }
  for (const goal of await listGoals(pool, today)) {
    if (goal.status === "achieved" && goal.achievedAt) {
      missing.push({
        code: `objectif-sport-${goal.id}`,
        category: "sport",
        title: `Objectif atteint : ${goal.title}`,
        earnedOn: localDate(goal.achievedAt),
        sourceItemId: goal.id,
      });
    }
  }
  // Lot 9 : paliers de films vus sur Streameo.
  for (const [milestone, day] of (await filmMilestoneDays(pool, FILM_MILESTONES)).reachedOn) {
    missing.push(filmTrophy(milestone, localDate(day)));
  }
  for (const award of missing) {
    if (takenCodes.has(award.code)) continue;
    if (dryRun) {
      sweep.awarded.push(award.title);
      continue;
    }
    const { id, created } = await awardTrophy(pool, award, actor);
    if (!created) continue;
    await announce(pool, award, id, today, actor);
    sweep.awarded.push(award.title);
  }
  return sweep;
}

// ── Idée du mois ─────────────────────────────────────────────────────────

/** Week-ends (samedi et dimanche) du mois sans aucun rendez-vous à l'agenda : « samedi 12 ». */
async function freeWeekends(db: Queryable, month: string): Promise<string[]> {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const first = `${month}-01`;
  const nextMonth = number === 12 ? `${year + 1}-01-01` : `${year}-${String(number + 1).padStart(2, "0")}-01`;
  const last = addDays(nextMonth, -1);
  const occurrences = await listOccurrences(
    db,
    new Date(`${addDays(first, -1)}T00:00:00Z`),
    new Date(`${addDays(nextMonth, 1)}T00:00:00Z`),
  );
  const busy = new Set<string>();
  for (const o of occurrences) {
    if (o.status === "cancelled") continue;
    // Un événement de plusieurs jours occupe chacun de ses jours.
    for (let day = localDate(o.start); day <= localDate(new Date(o.end.getTime() - 1)); day = addDays(day, 1)) busy.add(day);
  }
  const free: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) {
    if (new Date(`${day}T12:00:00Z`).getUTCDay() === 6 && !busy.has(day) && !busy.has(addDays(day, 1)))
      free.push(`samedi ${Number(day.slice(8))}`);
  }
  return free;
}

export type IdeaRun = { proposed: boolean; title: string | null; source: "claude" | "sylas" | null; reason?: string };

/**
 * Le 1er du mois (ou dans la première semaine si la règle a manqué le 1er) :
 * une ligne de la bucket list. Claude choisit selon la saison et les week-ends
 * libres ; sans IA, SYLAS choisit seul.
 */
export async function monthlyIdea(pool: Pool, ai: AiDeps, actor: Actor, today: string, dryRun: boolean): Promise<IdeaRun> {
  const month = today.slice(0, 7);
  if (Number(today.slice(8)) > 7)
    return { proposed: false, title: null, source: null, reason: "l'idée se propose dans la première semaine du mois" };
  if (await getMonthlyIdea(pool, month)) return { proposed: false, title: null, source: null, reason: "idée du mois déjà proposée" };
  const candidates = await ideaCandidates(pool, month);
  if (!candidates.length) return { proposed: false, title: null, source: null, reason: "bucket list vide ou entièrement cochée" };
  if (dryRun) return { proposed: true, title: null, source: null };
  const refs = candidates.slice(0, 80).map((c, i) => ({ ref: `b${i + 1}`, title: c.title, id: c.id }));
  let chosen: { id: string; title: string; reason: string | null; source: "claude" | "sylas" } | null = null;
  try {
    const { value } = await callClaudeJson(
      pool,
      ai,
      {
        purpose: "idee-du-mois",
        system: ideaSystemPrompt(),
        messages: [
          {
            role: "user",
            content: ideaUserContent({
              month,
              monthLabel: monthLabel(month),
              season: seasonOf(Number(month.slice(5))),
              freeWeekends: await freeWeekends(pool, month),
              lines: refs.map(({ ref, title }) => ({ ref, title })),
            }),
          },
        ],
        jsonSchema: ideaJsonSchema(refs.map((r) => r.ref)),
        maxTokens: 300,
        actor,
      },
      (raw) => ideaResultSchema(refs.map((r) => r.ref)).parse(raw),
    );
    const pick = refs.find((r) => r.ref === value.ref)!;
    chosen = { id: pick.id, title: pick.title, reason: value.reason || null, source: "claude" };
  } catch (error) {
    if (!(error instanceof AiUnavailableError || error instanceof AiCallError)) throw error;
  }
  if (!chosen) {
    const pick = fallbackIdea(candidates, month)!;
    chosen = { id: pick.id, title: pick.title, reason: null, source: "sylas" };
  }
  const saved = await saveMonthlyIdea(pool, { month, goalId: chosen.id, reason: chosen.reason, source: chosen.source }, actor);
  if (!saved) return { proposed: false, title: null, source: null, reason: "idée du mois déjà proposée" };
  await notify(pool, {
    level: "info",
    title: `Idée du mois : ${chosen.title}`.slice(0, 200),
    body: chosen.reason ?? "Une ligne de ta bucket list à viser ce mois-ci.",
    href: "/hall-of-fame/bucket-list",
    itemId: chosen.id,
    source: actor,
    dedupeKey: `idee-du-mois-${month}`,
  });
  return { proposed: true, title: chosen.title, source: chosen.source };
}

// ── Récap de l'année ─────────────────────────────────────────────────────

export type RecapRun = { year: number | null; source: "claude" | "sylas" | null; reason?: string };

/** Le 31 décembre : l'année en cours ; en janvier, l'année passée si son récap manque. */
export function recapYearFor(today: string, hasPrevious: boolean): number | null {
  const year = Number(today.slice(0, 4));
  if (today.slice(5) === "12-31") return year;
  if (today.slice(5, 7) === "01" && !hasPrevious) return year - 1;
  return null;
}

export async function yearRecap(pool: Pool, ai: AiDeps, actor: Actor, today: string, dryRun: boolean): Promise<RecapRun> {
  const previous = Number(today.slice(0, 4)) - 1;
  const year = recapYearFor(today, Boolean(await getYearRecap(pool, previous)));
  if (year === null) return { year: null, source: null, reason: "le récap se calcule le 31 décembre" };
  if (dryRun) return { year, source: null };
  const stats = await yearStats(pool, year, today);
  const trophies = (await listTrophies(pool, { year })).map((t) => t.title);
  let frame: { text: string; source: "claude" } | null = null;
  try {
    const { value } = await callClaudeJson(
      pool,
      ai,
      {
        purpose: "recap",
        system: frameSystemPrompt(),
        messages: [{ role: "user", content: frameUserContent(stats, trophies) }],
        jsonSchema: frameJsonSchema(),
        maxTokens: 400,
        actor,
      },
      (raw) => frameResultSchema.parse(raw),
    );
    frame = { text: value, source: "claude" };
  } catch (error) {
    if (!(error instanceof AiUnavailableError || error instanceof AiCallError)) throw error;
  }
  const recap = await saveYearRecap(pool, year, stats, frame, actor);
  await notify(pool, {
    level: "success",
    title: `Ton année ${year} est prête`,
    body: "Le récap et le texte du cadre t'attendent dans le Hall of Fame.",
    href: `/hall-of-fame/recap?annee=${year}`,
    source: actor,
    dedupeKey: `recap-annuel-${year}`,
  });
  return { year, source: recap.frameSource === "claude" ? "claude" : "sylas" };
}

// ── Carnet de voyage ─────────────────────────────────────────────────────

export type JournalRun = { written: string[]; waiting: number; skipped: number };

/**
 * Fin d'un voyage : visites notées (pins de la carte), puis brouillon du
 * carnet par Claude Sonnet à partir des étapes, photos, billets et dépenses.
 * Avec Immich branché, on attend que les photos aient été relues après le
 * dernier jour (trois jours au plus).
 */
export async function travelJournals(pool: Pool, ai: AiDeps, actor: Actor, today: string, dryRun: boolean): Promise<JournalRun> {
  const run: JournalRun = { written: [], waiting: 0, skipped: 0 };
  const immichConnected = await immichEnabled(pool);
  for (const trip of await tripsAwaitingJournal(pool, today)) {
    const waitForPhotos = immichConnected && !trip.photosReadAfterEnd && trip.endsOn >= addDays(today, -JOURNAL_WAIT_FOR_PHOTOS_DAYS);
    if (waitForPhotos) {
      run.waiting++;
      continue;
    }
    if (dryRun) {
      run.written.push(trip.title);
      continue;
    }
    await recordTripVisits(pool, trip.id, actor, today);
    const tickets = (await listTickets(pool, { tripId: trip.id }, today)).map((t) => ({
      category: ticketLabel(t.category),
      title: t.title,
      day: t.startsOn,
    }));
    const facts = await journalFacts(pool, trip.id, tickets, today);
    if (!hasJournalMaterial(facts)) {
      run.skipped++;
      continue;
    }
    try {
      const { value } = await callClaudeJson(
        pool,
        ai,
        {
          purpose: "carnet",
          system: journalSystemPrompt(),
          messages: [{ role: "user", content: journalUserContent(facts) }],
          jsonSchema: journalJsonSchema(),
          maxTokens: 2000,
          actor,
          itemId: trip.id,
        },
        (raw) => journalResultSchema.parse(raw),
      );
      if (!(await saveJournalDraft(pool, trip.id, value.text, actor, true))) continue;
    } catch (error) {
      if (error instanceof AiUnavailableError) break;
      if (error instanceof AiCallError) {
        run.skipped++;
        continue;
      }
      throw error;
    }
    await notify(pool, {
      level: "info",
      title: `Carnet de voyage prêt : ${trip.title}`.slice(0, 200),
      body: "Un brouillon t'attend : relis-le et réécris-le à ta façon.",
      href: `/voyages/${trip.id}#carnet`,
      itemId: trip.id,
      source: actor,
      dedupeKey: `carnet-${trip.id}`,
    });
    run.written.push(trip.title);
  }
  return run;
}
