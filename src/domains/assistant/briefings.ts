import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { notify } from "../../lib/notifications/notifications";
import { addDays, localDate, localTime, startOfLocalDay, startOfWeek, zonedTimeToInstant } from "../../lib/time";
import { responseText } from "../../ai/claude";
import { callClaude, type AiDeps } from "../../ai/gateway";
import { MORNING_SYSTEM, WEEKLY_REVIEW_SYSTEM } from "../../ai/prompts/briefings";
import { getAiSettings } from "../../ai/settings";
import { untrusted } from "../../ai/untrusted";
import { listOccurrences } from "../calendar/events";
import { countTaskViews, topPriorities } from "../tasks/tasks";
import { countMailViews, topMails } from "../mail/inbox";
import { listOpenParcels } from "../mail/parcels";
import { senderLabel } from "../mail/message";
import { hubCounts } from "../hub/hub";
import { listPeople } from "../crm/people";
import { countExpiringDocuments } from "../documents/documents";
import { formatSlot } from "../health/format";
import { daySchedule } from "../health/intakes";
import { readinessSuggestsLight } from "../sport/readiness";
import { getReadiness } from "../sport/readiness-store";
import { rotationState } from "../sport/workouts";
import { fetchWeather, weatherSentence, type Weather, type WeatherDeps } from "./weather";

/**
 * Textes rédigés par SYLAS (assistant, ADR 0019) : briefing du matin (6 h 30),
 * revue du dimanche (18 h), et le stockage commun aux autres textes (digest
 * des newsletters, point hebdo du méga hub).
 *
 * Le principe ne change pas d'un texte à l'autre : SYLAS rassemble les faits
 * lui-même (requêtes SQL, modules actifs seulement), puis Claude les met en
 * forme, SANS aucun outil. Un texte par type et par période (unique en base) :
 * l'automatisation peut repasser sans rien doubler.
 */
export const BRIEFING_KINDS = ["morning", "weekly_review", "newsletter_digest", "hub_weekly"] as const;
export type BriefingKind = (typeof BRIEFING_KINDS)[number];

export const BRIEFING_LABELS: Record<BriefingKind, string> = {
  morning: "Briefing du matin",
  weekly_review: "Revue du dimanche",
  newsletter_digest: "Digest des newsletters",
  hub_weekly: "Point hebdo du méga hub",
};

export type Briefing = {
  id: string;
  kind: BriefingKind;
  periodStart: string;
  periodEnd: string;
  content: string;
  facts: Record<string, unknown>;
  createdAt: Date;
};

type BriefingRow = {
  id: string;
  kind: BriefingKind;
  period_start: string;
  period_end: string;
  content: string;
  facts: Record<string, unknown>;
  created_at: Date;
};

function toBriefing(row: BriefingRow): Briefing {
  return {
    id: row.id,
    kind: row.kind,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    content: row.content,
    facts: row.facts,
    createdAt: row.created_at,
  };
}

const SELECT = `SELECT id, kind, period_start, period_end, content, facts, created_at FROM briefings`;

export async function getBriefing(db: Queryable, kind: BriefingKind, periodStart: string): Promise<Briefing | null> {
  const row = (await db.query<BriefingRow>(`${SELECT} WHERE kind = $1 AND period_start = $2`, [kind, periodStart])).rows[0];
  return row ? toBriefing(row) : null;
}

export async function latestBriefing(db: Queryable, kind: BriefingKind): Promise<Briefing | null> {
  const row = (await db.query<BriefingRow>(`${SELECT} WHERE kind = $1 ORDER BY period_start DESC LIMIT 1`, [kind])).rows[0];
  return row ? toBriefing(row) : null;
}

export async function listBriefings(db: Queryable, options: { kind?: BriefingKind; limit?: number } = {}): Promise<Briefing[]> {
  const rows = await db.query<BriefingRow>(
    `${SELECT} WHERE ($1::text IS NULL OR kind = $1) ORDER BY period_start DESC, created_at DESC LIMIT $2`,
    [options.kind ?? null, Math.min(Math.max(options.limit ?? 20, 1), 200)],
  );
  return rows.rows.map(toBriefing);
}

/**
 * Range un texte (un seul par type et par période) et prévient Alex. Sans
 * `replace`, un texte déjà écrit pour la période est gardé tel quel.
 */
export async function saveBriefing(
  pool: Pool,
  input: { kind: BriefingKind; periodStart: string; periodEnd: string; content: string; facts: Record<string, unknown>; replace?: boolean },
  options: { actor: Actor; notification?: { title: string; href: string; push: boolean } },
): Promise<Briefing> {
  return withTransaction(pool, async (client) => {
    const inserted = (
      await client.query<BriefingRow>(
        `INSERT INTO briefings (kind, period_start, period_end, content, facts) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (kind, period_start) DO UPDATE SET period_end = EXCLUDED.period_end, content = EXCLUDED.content,
           facts = EXCLUDED.facts, created_at = now()
           WHERE $6
         RETURNING id, kind, period_start, period_end, content, facts, created_at`,
        [
          input.kind,
          input.periodStart,
          input.periodEnd,
          input.content.slice(0, 20_000),
          JSON.stringify(input.facts),
          Boolean(input.replace),
        ],
      )
    ).rows[0];
    if (!inserted) return (await getBriefing(client, input.kind, input.periodStart))!;
    await emitEvent(client, { type: "assistant.briefing_created", actor: options.actor, payload: { kind: input.kind } });
    if (options.notification) {
      await notify(client, {
        level: "info",
        title: options.notification.title,
        href: options.notification.href,
        source: options.actor,
        dedupeKey: `briefing-${input.kind}-${input.periodStart}`,
        push: options.notification.push,
      });
    }
    return toBriefing(inserted);
  });
}

function clock(date: Date): string {
  return localTime(date).replace(":", " h ");
}

function frenchDate(date: string): string {
  return new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

export type MorningFacts = {
  today: string;
  weather: Weather | null;
  agenda: { time: string; title: string; location: string | null }[] | null;
  priorities: { title: string; dueOn: string | null; context: string | null }[] | null;
  tasksToday: number | null;
  tasksToSort: number | null;
  mails: {
    waiting: number;
    top: { from: string; subject: string; summary: string | null; urgency: number | null; dueOn: string | null }[];
  } | null;
  parcels: { expected: { title: string; expectedOn: string | null }[]; returnsSoon: { title: string; returnUntil: string }[] } | null;
  hub: { openTasks: number; urgentTasks: number; overdueTasks: number; newRequests: number } | null;
};

/** Rassemble les faits du briefing du matin, module par module (un module coupé n'apparaît pas). */
export async function gatherMorningFacts(pool: Pool, options: { now: Date; weather?: WeatherDeps }): Promise<MorningFacts> {
  const today = localDate(options.now);
  const on = async (id: string) => isModuleEnabled(pool, id);
  const [agendaOn, tasksOn, mailsOn, hubOn] = await Promise.all([on("agenda"), on("taches"), on("mails"), on("mega-hub")]);
  const settings = await getAiSettings(pool);
  const [weather, occurrences, priorities, counts, mailCounts, mails, parcels, hub] = await Promise.all([
    fetchWeather(settings.weather, options.weather),
    agendaOn ? listOccurrences(pool, startOfLocalDay(today), startOfLocalDay(addDays(today, 1))) : null,
    tasksOn ? topPriorities(pool, today, 3) : null,
    tasksOn ? countTaskViews(pool, today) : null,
    mailsOn ? countMailViews(pool) : null,
    mailsOn ? topMails(pool, 5) : null,
    mailsOn ? listOpenParcels(pool, today) : null,
    hubOn ? hubCounts(pool, today) : null,
  ]);
  return {
    today,
    weather,
    agenda: occurrences
      ? occurrences
          .filter((o) => o.status !== "cancelled")
          .map((o) => ({ time: o.allDay ? "toute la journée" : clock(o.start), title: o.title, location: o.location }))
      : null,
    priorities: priorities ? priorities.map((t) => ({ title: t.title, dueOn: t.dueOn, context: t.contextLabel })) : null,
    tasksToday: counts ? counts.aujourdhui : null,
    tasksToSort: counts ? counts["a-trier"] : null,
    mails:
      mailCounts && mails
        ? {
            waiting: mailCounts["a-traiter"],
            top: mails.map((m) => ({
              from: senderLabel(m.from),
              subject: m.subject,
              summary: m.summary,
              urgency: m.triage.urgency,
              dueOn: m.triage.dueOn,
            })),
          }
        : null,
    parcels: parcels
      ? {
          expected: parcels
            .filter((p) => (p.status === "ordered" || p.status === "shipped") && (!p.expectedOn || p.expectedOn <= addDays(today, 2)))
            .map((p) => ({ title: p.title, expectedOn: p.expectedOn })),
          returnsSoon: parcels
            .filter((p) => p.status === "delivered" && p.returnUntil && p.returnUntil <= addDays(today, 3))
            .map((p) => ({ title: p.title, returnUntil: p.returnUntil! })),
        }
      : null,
    hub: hub
      ? { openTasks: hub.openTasks, urgentTasks: hub.urgentTasks, overdueTasks: hub.overdueTasks, newRequests: hub.newRequests }
      : null,
  };
}

const URGENCY = ["", "basse", "normale", "haute", "critique"];

/** Texte envoyé à Claude : rubriques écrites par SYLAS, contenus externes entre balises. */
export function morningUserContent(facts: MorningFacts): string {
  const parts = [`Nous sommes le ${frenchDate(facts.today)} (${facts.today}).`];
  parts.push(`Météo : ${facts.weather ? weatherSentence(facts.weather) : "indisponible"}`);
  if (facts.agenda) {
    parts.push(
      `Agenda du jour (${facts.agenda.length}) :`,
      facts.agenda.length
        ? untrusted(
            "donnees_externes",
            facts.agenda.map((a) => `- ${a.time} : ${a.title}${a.location ? ` (${a.location})` : ""}`).join("\n"),
          )
        : "(rien)",
    );
  }
  if (facts.priorities) {
    parts.push(
      `Priorités (tâches les plus urgentes) ; ${facts.tasksToday ?? 0} tâche(s) pour aujourd'hui ou en retard, ${facts.tasksToSort ?? 0} à trier :`,
      facts.priorities.length
        ? untrusted(
            "donnees_externes",
            facts.priorities
              .map((t) => `- ${t.title}${t.dueOn ? ` (échéance ${t.dueOn})` : ""}${t.context ? ` [${t.context}]` : ""}`)
              .join("\n"),
          )
        : "(aucune)",
    );
  }
  if (facts.mails) {
    parts.push(
      `Mails à traiter : ${facts.mails.waiting}. Les plus urgents :`,
      facts.mails.top.length
        ? untrusted(
            "donnees_externes",
            facts.mails.top
              .map(
                (m) =>
                  `- de ${m.from} : « ${m.subject} »${m.summary ? ` — ${m.summary}` : ""}${m.urgency ? ` (urgence ${URGENCY[m.urgency]})` : ""}${m.dueOn ? ` (échéance ${m.dueOn})` : ""}`,
              )
              .join("\n"),
          )
        : "(aucun)",
    );
  }
  if (facts.parcels && (facts.parcels.expected.length || facts.parcels.returnsSoon.length)) {
    parts.push(
      "Colis :",
      untrusted(
        "donnees_externes",
        [
          ...facts.parcels.expected.map((p) => `- attendu${p.expectedOn ? ` le ${p.expectedOn}` : ""} : ${p.title}`),
          ...facts.parcels.returnsSoon.map((p) => `- retour possible jusqu'au ${p.returnUntil} : ${p.title}`),
        ].join("\n"),
      ),
    );
  }
  if (facts.hub) {
    parts.push(
      `Applications (méga hub) : ${facts.hub.openTasks} tâche(s) ouverte(s), dont ${facts.hub.urgentTasks} urgente(s) et ${facts.hub.overdueTasks} en retard ; ${facts.hub.newRequests} nouvelle(s) demande(s) d'utilisateurs.`,
    );
  }
  return parts.join("\n\n");
}

export type BriefingDeps = AiDeps & { weather?: WeatherDeps };

/** Briefing du matin (automatisation « Briefing du matin », 6 h 30) : rangé, notifié sur l'iPhone. */
/**
 * Lignes que SYLAS ajoute lui-même au briefing du matin, SANS passer par
 * Claude (lot 3) : les heures de prise (jamais un nom, ADR 0024), les
 * anniversaires du jour et les documents à renouveler ; lot 5 : la séance
 * prévue (et la version allégée si la forme du jour la propose). Rien de
 * Strava ici ni chez Claude (politique de l'API Strava, ADR 0028).
 */
export async function morningAppendix(pool: Pool, today: string): Promise<string[]> {
  const [healthOn, crmOn, documentsOn, sportOn] = await Promise.all([
    isModuleEnabled(pool, "sante"),
    isModuleEnabled(pool, "crm"),
    isModuleEnabled(pool, "documents"),
    isModuleEnabled(pool, "sport"),
  ]);
  const [slots, birthdays, expiring, rotation, readiness] = await Promise.all([
    healthOn ? daySchedule(pool, today) : [],
    crmOn ? listPeople(pool, { birthdayWithinDays: 0 }, zonedTimeToInstant(today, "12:00")) : [],
    documentsOn ? countExpiringDocuments(pool, today) : null,
    sportOn ? rotationState(pool, today) : null,
    sportOn ? getReadiness(pool, today) : null,
  ]);
  const lines: string[] = [];
  if (rotation?.plan.kind === "planned") {
    const light = readiness && readinessSuggestsLight(readiness.level) ? " (version allégée proposée)" : "";
    lines.push(`Séance prévue aujourd'hui : ${rotation.plan.routine.name}${light}.`);
  }
  const intakes = slots.reduce((n, s) => n + s.entries.length, 0);
  if (intakes)
    lines.push(`Prises du jour : ${slots.map((s) => formatSlot(s.time)).join(", ")} (${intakes} prise${intakes > 1 ? "s" : ""}).`);
  for (const person of birthdays) {
    const age = person.nextBirthday?.age;
    lines.push(`Anniversaire aujourd'hui : ${person.displayName}${age ? ` (${age} ans)` : ""}.`);
  }
  if (expiring && expiring.expired + expiring.soon > 0) {
    const parts = [
      expiring.expired ? `${expiring.expired} expiré${expiring.expired > 1 ? "s" : ""}` : "",
      expiring.soon ? `${expiring.soon} à renouveler bientôt` : "",
    ].filter(Boolean);
    lines.push(`Documents : ${parts.join(", ")}.`);
  }
  return lines;
}

export async function createMorningBriefing(
  pool: Pool,
  deps: BriefingDeps,
  options: { now?: Date; actor: Actor; force?: boolean; signal?: AbortSignal },
): Promise<{ briefing: Briefing; created: boolean }> {
  const now = options.now ?? deps.now?.() ?? new Date();
  const today = localDate(now);
  const existing = await getBriefing(pool, "morning", today);
  if (existing && !options.force) return { briefing: existing, created: false };
  const facts = await gatherMorningFacts(pool, { now, weather: deps.weather });
  const result = await callClaude(pool, deps, {
    purpose: "briefing",
    system: MORNING_SYSTEM,
    messages: [{ role: "user", content: morningUserContent(facts) }],
    maxTokens: 900,
    actor: options.actor,
    signal: options.signal,
  });
  const appendix = await morningAppendix(pool, today);
  const text = responseText(result.response) || "Rien de particulier aujourd'hui.";
  const briefing = await saveBriefing(
    pool,
    {
      kind: "morning",
      periodStart: today,
      periodEnd: today,
      content: appendix.length ? `${text}\n\n${appendix.map((line) => `— ${line}`).join("\n")}` : text,
      // Des chiffres seulement : le texte lui-même suffit pour relire le détail.
      facts: {
        events: facts.agenda?.length ?? null,
        tasksToday: facts.tasksToday,
        mailsWaiting: facts.mails?.waiting ?? null,
        weather: facts.weather ? { temperature: Math.round(facts.weather.current.temperature), code: facts.weather.current.code } : null,
      },
      replace: options.force,
    },
    { actor: options.actor, notification: { title: "Ton briefing du matin est prêt", href: "/#briefing", push: true } },
  );
  return { briefing, created: true };
}

export type WeeklyFacts = {
  weekStart: string;
  today: string;
  done: { count: number; examples: string[] } | null;
  overdue: { count: number; examples: string[] } | null;
  awaitingReply: { count: number; examples: { from: string; subject: string }[] } | null;
  nextWeek: { day: string; time: string; title: string }[] | null;
  deadlines: { title: string; dueOn: string }[] | null;
  hub: { openTasks: number; overdueTasks: number; newRequests: number } | null;
};

/** Faits de la revue du dimanche : la semaine écoulée (du lundi à aujourd'hui) et les sept jours suivants. */
export async function gatherWeeklyFacts(pool: Pool, options: { now: Date }): Promise<WeeklyFacts> {
  const today = localDate(options.now);
  const weekStart = startOfWeek(today);
  const from = startOfLocalDay(weekStart);
  const tomorrow = addDays(today, 1);
  const on = async (id: string) => isModuleEnabled(pool, id);
  const [agendaOn, tasksOn, mailsOn, hubOn] = await Promise.all([on("agenda"), on("taches"), on("mails"), on("mega-hub")]);

  const done = tasksOn
    ? (
        await pool.query<{ title: string; total: number }>(
          `SELECT i.title, count(*) OVER ()::int AS total FROM tasks t JOIN items i ON i.id = t.item_id
            WHERE t.status = 'done' AND t.completed_at >= $1 AND i.archived_at IS NULL
            ORDER BY t.completed_at DESC LIMIT 8`,
          [from],
        )
      ).rows
    : null;
  const overdue = tasksOn
    ? (
        await pool.query<{ title: string; total: number }>(
          `SELECT i.title, count(*) OVER ()::int AS total FROM tasks t JOIN items i ON i.id = t.item_id
            WHERE t.status IN ('todo', 'in_progress') AND t.due_on < $1::date AND i.archived_at IS NULL
            ORDER BY t.due_on LIMIT 8`,
          [today],
        )
      ).rows
    : null;
  const deadlines = tasksOn
    ? (
        await pool.query<{ title: string; due_on: string }>(
          `SELECT i.title, t.due_on FROM tasks t JOIN items i ON i.id = t.item_id
            WHERE t.status IN ('todo', 'in_progress', 'waiting') AND t.due_on BETWEEN $1::date AND $1::date + 7 AND i.archived_at IS NULL
            ORDER BY t.due_on, t.importance DESC LIMIT 12`,
          [tomorrow],
        )
      ).rows
    : null;
  const awaiting = mailsOn
    ? (
        await pool.query<{ from_name: string | null; from_address: string | null; subject: string; total: number }>(
          `SELECT m.from_name, m.from_address, m.subject, count(*) OVER ()::int AS total
             FROM mail_messages m JOIN mail_triage t ON t.item_id = m.item_id JOIN items i ON i.id = m.item_id
            WHERE t.needs_reply AND m.folder = 'inbox' AND m.handled_at IS NULL AND i.archived_at IS NULL
            ORDER BY t.urgency DESC NULLS LAST, m.received_at LIMIT 8`,
        )
      ).rows
    : null;
  const occurrences = agendaOn ? await listOccurrences(pool, startOfLocalDay(tomorrow), startOfLocalDay(addDays(tomorrow, 7))) : null;
  const hub = hubOn ? await hubCounts(pool, today) : null;
  return {
    weekStart,
    today,
    done: done ? { count: done[0]?.total ?? 0, examples: done.map((r) => r.title) } : null,
    overdue: overdue ? { count: overdue[0]?.total ?? 0, examples: overdue.map((r) => r.title) } : null,
    awaitingReply: awaiting
      ? {
          count: awaiting[0]?.total ?? 0,
          examples: awaiting.map((r) => ({
            from: senderLabel(r.from_address ? { name: r.from_name, address: r.from_address } : null),
            subject: r.subject,
          })),
        }
      : null,
    nextWeek: occurrences
      ? occurrences
          .filter((o) => o.status !== "cancelled")
          .slice(0, 20)
          .map((o) => ({ day: frenchDate(localDate(o.start)), time: o.allDay ? "toute la journée" : clock(o.start), title: o.title }))
      : null,
    deadlines: deadlines ? deadlines.map((r) => ({ title: r.title, dueOn: r.due_on })) : null,
    hub: hub ? { openTasks: hub.openTasks, overdueTasks: hub.overdueTasks, newRequests: hub.newRequests } : null,
  };
}

export function weeklyUserContent(facts: WeeklyFacts): string {
  const list = (lines: string[]) => (lines.length ? untrusted("donnees_externes", lines.join("\n")) : "(rien)");
  const parts = [`Revue de la semaine du ${frenchDate(facts.weekStart)} au ${frenchDate(facts.today)}.`];
  if (facts.done)
    parts.push(`Tâches faites cette semaine : ${facts.done.count}. Exemples :`, list(facts.done.examples.map((t) => `- ${t}`)));
  if (facts.overdue) parts.push(`Tâches en retard : ${facts.overdue.count}.`, list(facts.overdue.examples.map((t) => `- ${t}`)));
  if (facts.awaitingReply) {
    parts.push(
      `Mails qui attendent une réponse : ${facts.awaitingReply.count}.`,
      list(facts.awaitingReply.examples.map((m) => `- de ${m.from} : « ${m.subject} »`)),
    );
  }
  if (facts.nextWeek)
    parts.push("Agenda des sept prochains jours :", list(facts.nextWeek.map((o) => `- ${o.day}, ${o.time} : ${o.title}`)));
  if (facts.deadlines) parts.push("Échéances des sept prochains jours :", list(facts.deadlines.map((d) => `- ${d.dueOn} : ${d.title}`)));
  if (facts.hub) {
    parts.push(
      `Applications : ${facts.hub.openTasks} tâche(s) ouverte(s), ${facts.hub.overdueTasks} en retard, ${facts.hub.newRequests} nouvelle(s) demande(s).`,
    );
  }
  parts.push("Dépenses et charge d'entraînement : modules pas encore installés (lots 4 et 5).");
  return parts.join("\n\n");
}

/** Revue du dimanche (automatisation « Revue du dimanche », 18 h). */
export async function createWeeklyReview(
  pool: Pool,
  deps: AiDeps,
  options: { now?: Date; actor: Actor; force?: boolean; signal?: AbortSignal },
): Promise<{ briefing: Briefing; created: boolean }> {
  const now = options.now ?? deps.now?.() ?? new Date();
  const today = localDate(now);
  const weekStart = startOfWeek(today);
  const existing = await getBriefing(pool, "weekly_review", weekStart);
  if (existing && !options.force) return { briefing: existing, created: false };
  const facts = await gatherWeeklyFacts(pool, { now });
  const result = await callClaude(pool, deps, {
    purpose: "revue",
    system: WEEKLY_REVIEW_SYSTEM,
    messages: [{ role: "user", content: weeklyUserContent(facts) }],
    maxTokens: 1400,
    actor: options.actor,
    signal: options.signal,
  });
  const briefing = await saveBriefing(
    pool,
    {
      kind: "weekly_review",
      periodStart: weekStart,
      periodEnd: today,
      content: responseText(result.response) || "Semaine calme : rien à signaler.",
      facts: {
        done: facts.done?.count ?? null,
        overdue: facts.overdue?.count ?? null,
        awaitingReply: facts.awaitingReply?.count ?? null,
        nextWeekEvents: facts.nextWeek?.length ?? null,
      },
      replace: options.force,
    },
    { actor: options.actor, notification: { title: "Ta revue du dimanche est prête", href: "/assistant/textes?type=revue", push: true } },
  );
  return { briefing, created: true };
}
