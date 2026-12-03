import type { Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { linkItems } from "../lib/items/links";
import { notificationExists, notify } from "../lib/notifications/notifications";
import { addDays, localTime, zonedTimeToInstant } from "../lib/time";
import { listEventParticipants, listStartingOccurrences } from "../domains/calendar/events";
import { formatBirthday } from "../domains/crm/format";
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
export const GIFT_DAYS_BEFORE = 21;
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

/** Personnes « à suivre » dont le délai sans nouvelles est dépassé : une notification par échéance. */
export async function notifyDueContacts(db: Queryable, actor: Actor, dryRun: boolean): Promise<string[]> {
  const people = await listPeople(db, { dueForContact: true, limit: 1000 });
  const done: string[] = [];
  for (const person of people) {
    const key = `relance:${person.id}:${person.contactDueOn}`;
    if (await notificationExists(db, key)) continue;
    done.push(person.id);
    if (dryRun) continue;
    await notify(db, {
      level: "info",
      title: `Prendre des nouvelles de ${person.displayName.slice(0, 120)}`,
      body: person.lastInteractionAt
        ? `Dernier échange il y a plus de ${person.keepInTouchDays} jours.`
        : `Aucun échange connu ; tu voulais en avoir tous les ${person.keepInTouchDays} jours.`,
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
 * Trois semaines avant l'anniversaire d'une personne importante ou qui a des
 * idées cadeaux : une tâche « Cadeau pour… », reliée à elle, avec ses idées.
 */
export async function createGiftTasks(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const people = (await listPeople(db, { birthdayWithinDays: GIFT_DAYS_BEFORE, limit: 1000 }, noonOf(today))).filter(
    (p) => (p.important || Boolean(p.giftIdeas)) && p.nextBirthday && p.nextBirthday.inDays >= 1,
  );
  const created: string[] = [];
  for (const person of people) {
    const birthday = person.nextBirthday!;
    const externalId = `cadeau:${person.id}:${birthday.date}`;
    const exists = await db.query(`SELECT 1 FROM items WHERE source = 'automation' AND external_id = $1`, [externalId]);
    if (exists.rowCount) continue;
    created.push(person.id);
    if (dryRun) continue;
    const due = addDays(birthday.date, -3) >= today ? addDays(birthday.date, -3) : today;
    const task = await createTask(
      db,
      {
        title: `Cadeau pour ${person.displayName.slice(0, 120)} (anniversaire le ${formatBirthday({ ...person.birthday!, year: null })})`,
        notes: person.giftIdeas ? `Idées : ${person.giftIdeas}` : "Pas encore d'idée : sa fiche a un champ « Idées cadeaux ».",
        contextId: person.contextId,
        dueOn: due,
        importance: 3,
        source: "automation",
        externalId,
      },
      actor,
    );
    await linkItems(db, { fromItemId: task.id, toItemId: person.id, relation: "involves" }, actor);
  }
  return created;
}

/**
 * Une heure avant un rendez-vous avec une personne connue (invitée, ou
 * reliée à l'événement) : notification qui mène à sa fiche — derniers
 * échanges, tâches ouvertes avec elle.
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
      body: `Derniers échanges et tâches ouvertes sur ${people.length > 1 ? `les fiches (${plural(people.length, "personne", "personnes")})` : "sa fiche"}.`,
      href: `/contacts/${people[0]!.id}?rendez-vous=${meeting.eventId}`,
      itemId: meeting.eventId,
      source: actor,
      dedupeKey: key,
      push: true,
    });
  }
  return notified;
}
