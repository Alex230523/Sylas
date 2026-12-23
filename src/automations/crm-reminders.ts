import type { Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { linkItems } from "../lib/items/links";
import { notificationExists, notify } from "../lib/notifications/notifications";
import { addDays, daysBetween, localTime, zonedTimeToInstant } from "../lib/time";
import { listEventParticipants, listStartingOccurrences } from "../domains/calendar/events";
import { formatBirthday } from "../domains/crm/format";
import { birthdayTaskKey, GIFT_LEAD_DAYS, giftLeadDays, giftTaskKey, listGifts, OCCASIONS } from "../domains/crm/gifts";
import { listTouches } from "../domains/crm/touch";
import { listPeople, peopleByEmails, peopleLinkedTo, type PersonListEntry } from "../domains/crm/people";
import { createTask } from "../domains/tasks/tasks";
import { ownMailAddresses } from "../domains/mail/participants";

/**
 * Automatisations du lot 3 autour du CRM (docs/cahier-des-charges/crm.md) :
 * relances (anniversaires, personnes « à suivre » sans nouvelles), tâche
 * « cadeau » trois semaines avant un anniversaire, préparation d'un
 * rendez-vous une heure avant.
 *
 * Elles ne concernent que les personnes SUIVIES (importantes, avec un rythme
 * de relance ou des idées cadeaux) : les centaines de fiches de l'iPhone
 * n'ont pas toutes vocation à faire sonner SYLAS. Chaque rappel ne vient
 * qu'une fois (clé de notification, ou identifiant de tâche déterministe).
 * Rien ne part hors de SYLAS.
 */
const MEETING_LEAD_MINUTES = { from: 45, to: 75 };

/** Midi à Bruxelles ce jour-là : les listes calculent les anniversaires par rapport à ce jour (rejouable dans les tests). */
const noonOf = (day: string) => zonedTimeToInstant(day, "12:00");

const isFollowed = (p: PersonListEntry) => p.important || p.keepInTouchDays !== null || Boolean(p.giftIdeas);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Anniversaires du jour des personnes suivies : une notification chacun. */
export async function notifyBirthdays(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const people = (await listPeople(db, { birthdayWithinDays: 0, limit: 1000 }, noonOf(today))).filter(isFollowed);
  const done: string[] = [];
  for (const person of people) {
    const key = `anniversaire:${person.id}:${today}`;
    if (await notificationExists(db, key)) continue;
    done.push(person.id);
    if (dryRun) continue;
    const age = person.nextBirthday?.age;
    await notify(db, {
      level: "info",
      title: `Anniversaire de ${person.displayName.slice(0, 120)} aujourd'hui${age ? ` (${age} ans)` : ""}`,
      body: "Sa fiche propose un petit message à envoyer.",
      href: `/contacts/${person.id}`,
      itemId: person.id,
      source: actor,
      dedupeKey: key,
      push: true,
    });
  }
  return done;
}

/**
 * Relations à entretenir (V7, 10C) dont l'échéance est passée : une notification par échéance. Une personne dont on
 * attend déjà une réponse par mail a sa relance : pas de second rappel.
 */
export async function notifyDueContacts(db: Queryable, actor: Actor, dryRun: boolean): Promise<string[]> {
  const due = (await listTouches(db)).filter((t) => t.state === "due" && !t.awaitingReply);
  const done: string[] = [];
  for (const touch of due) {
    const key = `relance:${touch.personId}:${touch.dueOn}`;
    if (await notificationExists(db, key)) continue;
    done.push(touch.personId);
    if (dryRun) continue;
    await notify(db, {
      level: "info",
      title: `Prendre des nouvelles de ${touch.name.slice(0, 120)}`,
      body:
        touch.lastExchange || touch.lastEncounter
          ? `Pas de nouvelles depuis plus de ${touch.days} jours.`
          : `Aucun échange connu ; tu voulais en avoir tous les ${touch.days} jours.`,
      href: `/contacts/${touch.personId}?onglet=relation`,
      itemId: touch.personId,
      source: actor,
      dedupeKey: key,
      push: true,
    });
  }
  return done;
}

/**
 * Avant l'anniversaire d'une personne importante ou qui a des idées cadeaux (trois semaines, ou son propre délai), et
 * avant la date d'un autre cadeau prévu : une tâche « Cadeau pour… », reliée à elle, avec ses idées. Rien si le cadeau
 * de cette occasion est déjà acheté ou offert.
 */
export async function createGiftTasks(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const gifts = await listGifts(db, { limit: 1000 });
  const ofPerson = (id: string) => gifts.filter((g) => g.personId === id);
  const people = await listPeople(db, { birthdayWithinDays: 120, limit: 1000 }, noonOf(today));
  const leads = await giftLeadDays(db, [...people.map((p) => p.id), ...gifts.map((g) => g.personId)]);
  const leadOf = (id: string) => leads.get(id) ?? GIFT_LEAD_DAYS;
  const created: string[] = [];
  const create = async (input: {
    personId: string;
    externalId: string;
    title: string;
    notes: string;
    contextId: string | null;
    date: string;
  }) => {
    const exists = await db.query(`SELECT 1 FROM items WHERE source = 'automation' AND external_id = $1`, [input.externalId]);
    if (exists.rowCount) return;
    created.push(input.personId);
    if (dryRun) return;
    const task = await createTask(
      db,
      {
        title: input.title,
        notes: input.notes,
        contextId: input.contextId,
        dueOn: addDays(input.date, -3) >= today ? addDays(input.date, -3) : today,
        importance: 3,
        source: "automation",
        externalId: input.externalId,
      },
      actor,
    );
    await linkItems(db, { fromItemId: task.id, toItemId: input.personId, relation: "involves" }, actor);
  };

  for (const person of people) {
    const birthday = person.nextBirthday!;
    const planned = ofPerson(person.id).filter((g) => g.occasion === "birthday");
    if (birthday.inDays < 1 || birthday.inDays > leadOf(person.id)) continue;
    if (planned.some((g) => g.status !== "idea" && g.targetDate === birthday.date)) continue;
    const ideas = [person.giftIdeas, ...planned.filter((g) => g.status === "idea").map((g) => g.title)].filter(Boolean);
    if (!person.important && !ideas.length) continue;
    await create({
      personId: person.id,
      externalId: birthdayTaskKey(person.id, birthday.date),
      title: `Cadeau pour ${person.displayName.slice(0, 120)} (anniversaire le ${formatBirthday({ ...person.birthday!, year: null })})`,
      notes: ideas.length ? `Idées : ${ideas.join("\n")}` : "Pas encore d'idée : sa fiche a un onglet « Relation » pour les noter.",
      contextId: person.contextId,
      date: birthday.date,
    });
  }
  for (const gift of gifts) {
    if (gift.occasion === "birthday" || gift.status !== "idea" || !gift.targetDate) continue;
    const inDays = daysBetween(today, gift.targetDate);
    if (inDays < 1 || inDays > leadOf(gift.personId)) continue;
    await create({
      personId: gift.personId,
      externalId: giftTaskKey(gift.id),
      title: `Cadeau pour ${gift.personName.slice(0, 120)} (${gift.occasion === "christmas" ? OCCASIONS.christmas : "occasion à venir"})`,
      notes: `Idée : ${gift.title}`,
      contextId: null,
      date: gift.targetDate,
    });
  }
  return created;
}

/**
 * Une heure avant un rendez-vous avec une personne connue (invitée, ou
 * reliée à l'événement) : notification qui mène à la préparation du
 * rendez-vous (V7, 10C) — échanges, engagements, tâches, documents.
 */
export async function prepareMeetings(db: Queryable, now: Date, actor: Actor, dryRun: boolean): Promise<string[]> {
  const from = new Date(now.getTime() + MEETING_LEAD_MINUTES.from * 60_000);
  const to = new Date(now.getTime() + MEETING_LEAD_MINUTES.to * 60_000);
  const own = new Set(await ownMailAddresses(db));
  const meetings = await listEventParticipants(db, from, to);
  const byEmail = await peopleByEmails(
    db,
    meetings.flatMap((m) => m.emails).filter((e) => !own.has(e)),
  );
  // Personnes reliées à la main à un événement (« Concerne »), même sans invitation.
  const occurrences = (await listStartingOccurrences(db, from, to)).filter((o) => !o.cancelled);
  const linked = await peopleLinkedTo(
    db,
    occurrences.map((o) => o.eventItemId),
  );
  const pairs = new Map<string, { eventId: string; start: Date; people: Set<string> }>();
  const add = (eventId: string, start: Date, person: string) => {
    const key = `${eventId}|${start.toISOString()}`;
    const entry = pairs.get(key) ?? { eventId, start, people: new Set<string>() };
    entry.people.add(person);
    pairs.set(key, entry);
  };
  for (const m of meetings) for (const e of m.emails) for (const p of byEmail.get(e) ?? []) add(m.eventItemId, m.start, p);
  for (const o of occurrences) for (const p of linked.get(o.eventItemId) ?? []) add(o.eventItemId, o.startsAt, p);

  const notified: string[] = [];
  for (const meeting of pairs.values()) {
    const key = `preparation:${meeting.eventId}:${meeting.start.toISOString()}`;
    if (await notificationExists(db, key)) continue;
    const people = (
      await db.query<{ id: string; title: string }>(`SELECT id, title FROM items WHERE id = ANY($1::uuid[]) ORDER BY title`, [
        [...meeting.people],
      ])
    ).rows;
    if (!people.length) continue;
    notified.push(meeting.eventId);
    if (dryRun) continue;
    const names = people.map((p) => p.title.slice(0, 60));
    await notify(db, {
      level: "info",
      title: `À ${localTime(meeting.start).replace(":", " h ")} : rendez-vous avec ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`,
      body: `Échanges, tâches et engagements réunis (${plural(people.length, "personne", "personnes")}).`,
      href: `/agenda/evenements/${meeting.eventId}/preparer?occurrence=${meeting.start.toISOString()}`,
      itemId: meeting.eventId,
      source: actor,
      dedupeKey: key,
      push: true,
    });
  }
  return notified;
}
