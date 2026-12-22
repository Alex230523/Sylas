import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isProjectContext } from "../../lib/contexts/projects";
import { setParticipation } from "../calendar/participants";
import { eventPeople, personEvents } from "../calendar/event-links";

/**
 * Les rencontres notées par Alex — « Je l'ai croisé » (Communication V7, C6).
 *
 * Une rencontre est un compte rendu commun : plusieurs personnes peuvent y figurer, et une correction le change pour
 * toutes. Avant d'en créer une, on propose d'en rejoindre une proche (même moment) plutôt que de faire un doublon.
 * Le motif est celui qu'Alex écrit, jamais déduit d'un lieu. Une rencontre rattachée à une occurrence d'événement
 * y confirme la présence sur place et la rencontre. Rien ne part vers iCloud ni vers le calendrier.
 */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullish();

export const encounterInput = z
  .strictObject({
    personIds: z.array(z.uuid()).min(1).max(50),
    occurredAt: z.iso.datetime({ offset: true }),
    approximate: z.boolean().default(false),
    place: text(200),
    eventId: z.uuid().nullish(),
    occurrenceStart: z.iso.datetime({ offset: true }).nullish(),
    contextId: z.string().max(64).nullish(),
    reason: text(200),
    note: text(2000),
    source: z.enum(["manual", "agenda"]).default("manual"),
    /** Rejoindre une rencontre déjà notée (la suggestion acceptée) au lieu d'en créer une. */
    joinEncounterId: z.uuid().nullish(),
  })
  .refine((d) => !d.eventId === !d.occurrenceStart, "Un événement se désigne avec son occurrence.");

export type Encounter = {
  id: string;
  occurredAt: Date;
  approximate: boolean;
  place: string | null;
  eventId: string | null;
  eventTitle: string | null;
  occurrenceStart: Date | null;
  contextId: string | null;
  reason: string | null;
  note: string | null;
  source: "manual" | "agenda";
  createdAt: Date;
  people: { id: string; name: string }[];
};

const SELECT = `SELECT x.id, x.occurred_at, x.approximate, x.place, x.event_item_id, ev.title AS event_title, x.occurrence_start,
       x.context_id, x.reason, x.note, x.source, x.created_at,
       coalesce((SELECT json_agg(json_build_object('id', p.person_id, 'name', i.title) ORDER BY i.title)
                   FROM crm_encounter_people p JOIN items i ON i.id = p.person_id WHERE p.encounter_id = x.id), '[]') AS people
  FROM crm_encounters x LEFT JOIN items ev ON ev.id = x.event_item_id`;

type Row = {
  id: string;
  occurred_at: Date;
  approximate: boolean;
  place: string | null;
  event_item_id: string | null;
  event_title: string | null;
  occurrence_start: Date | null;
  context_id: string | null;
  reason: string | null;
  note: string | null;
  source: "manual" | "agenda";
  created_at: Date;
  people: { id: string; name: string }[];
};
const toEncounter = (r: Row): Encounter => ({
  id: r.id,
  occurredAt: r.occurred_at,
  approximate: r.approximate,
  place: r.place,
  eventId: r.event_item_id,
  eventTitle: r.event_title,
  occurrenceStart: r.occurrence_start,
  contextId: r.context_id,
  reason: r.reason,
  note: r.note,
  source: r.source,
  createdAt: r.created_at,
  people: r.people,
});

export async function getEncounter(db: Queryable, id: string): Promise<Encounter | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE x.id = $1`, [id])).rows[0];
  return row ? toEncounter(row) : null;
}

export async function personEncounters(db: Queryable, personId: string, limit = 200): Promise<Encounter[]> {
  if (!z.uuid().safeParse(personId).success) return [];
  return (
    await db.query<Row>(
      `${SELECT} WHERE EXISTS (SELECT 1 FROM crm_encounter_people p WHERE p.encounter_id = x.id AND p.person_id = $1)
        ORDER BY x.occurred_at DESC, x.id LIMIT $2`,
      [personId, limit],
    )
  ).rows.map(toEncounter);
}

/** Les rencontres déjà notées autour de ce moment (6 heures par défaut) : à rejoindre plutôt qu'à dupliquer. */
export async function nearbyEncounters(db: Queryable, at: Date, hours = 6): Promise<Encounter[]> {
  return (
    await db.query<Row>(`${SELECT} WHERE x.occurred_at BETWEEN $1 AND $2 ORDER BY abs(extract(epoch FROM x.occurred_at - $3)) LIMIT 5`, [
      new Date(at.getTime() - hours * 3_600_000),
      new Date(at.getTime() + hours * 3_600_000),
      at,
    ])
  ).rows.map(toEncounter);
}

/** Les rencontres notées sur une période (toutes personnes) : l'écran y cherche une rencontre proche à rejoindre. */
export async function recentEncounters(db: Queryable, from: Date, to: Date, limit = 50): Promise<Encounter[]> {
  return (
    await db.query<Row>(`${SELECT} WHERE x.occurred_at BETWEEN $1 AND $2 ORDER BY x.occurred_at DESC LIMIT $3`, [from, to, limit])
  ).rows.map(toEncounter);
}

async function checkContext(db: Queryable, contextId: string | null | undefined) {
  if (!contextId) return null;
  const row = (
    await db.query<{ id: string; parent_id: string | null }>(`SELECT id, parent_id FROM contexts WHERE id = $1 AND archived_at IS NULL`, [
      contextId,
    ])
  ).rows[0];
  // Un projet existant seulement : Couple, Famille, Amis, Foyer et Vacances sont des catégories, pas des projets.
  if (!row || !isProjectContext(row)) throw new AppError("INVALID_INPUT", "Ce projet n'existe pas.");
  return row.id;
}

async function confirmOnEvent(db: Queryable, eventId: string, occurrenceStart: string, personIds: string[], actor: Actor) {
  for (const personId of personIds)
    await setParticipation(db, { eventId, occurrenceStart, personId, presence: "onsite", met: "met" }, actor);
}

/** « Je l'ai croisé » : une rencontre nouvelle, ou des personnes ajoutées à une rencontre proche déjà notée. */
export async function recordEncounter(db: Queryable, input: z.input<typeof encounterInput>, actor: Actor): Promise<Encounter> {
  const data = encounterInput.parse(input);
  const personIds = [...new Set(data.personIds)];
  return withTransaction(db, async (client) => {
    const known = (
      await client.query<{ item_id: string }>(
        `SELECT p.item_id FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = ANY($1::uuid[]) AND i.archived_at IS NULL`,
        [personIds],
      )
    ).rows;
    if (known.length !== personIds.length) throw new AppError("NOT_FOUND", "Une des personnes est introuvable.");
    let id: string;
    if (data.joinEncounterId) {
      const existing = await getEncounter(client, data.joinEncounterId);
      if (!existing) throw new AppError("NOT_FOUND", "Cette rencontre est introuvable.");
      id = existing.id;
      if (existing.eventId && existing.occurrenceStart)
        await confirmOnEvent(client, existing.eventId, existing.occurrenceStart.toISOString(), personIds, actor);
    } else {
      const contextId = await checkContext(client, data.contextId);
      id = (
        await client.query<{ id: string }>(
          `INSERT INTO crm_encounters (occurred_at, approximate, place, event_item_id, occurrence_start, context_id, reason, note, source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [
            new Date(data.occurredAt),
            data.approximate,
            data.place ?? null,
            data.eventId ?? null,
            data.occurrenceStart ? new Date(data.occurrenceStart) : null,
            contextId,
            data.reason ?? null,
            data.note ?? null,
            data.source,
          ],
        )
      ).rows[0]!.id;
      if (data.eventId && data.occurrenceStart) await confirmOnEvent(client, data.eventId, data.occurrenceStart, personIds, actor);
    }
    await client.query(`INSERT INTO crm_encounter_people (encounter_id, person_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`, [
      id,
      personIds,
    ]);
    await emitEvent(client, {
      type: "crm.encounter_recorded",
      actor,
      payload: { people: personIds.length, joined: Boolean(data.joinEncounterId), event: Boolean(data.eventId) },
    });
    return (await getEncounter(client, id))!;
  });
}

export const encounterPatchInput = z.strictObject({
  id: z.uuid(),
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  approximate: z.boolean().optional(),
  place: text(200),
  contextId: z.string().max(64).nullish(),
  reason: text(200),
  note: text(2000),
});

/** Corriger le compte rendu commun : la correction vaut pour toutes les personnes de la rencontre. */
export async function updateEncounter(db: Queryable, input: z.input<typeof encounterPatchInput>, actor: Actor): Promise<Encounter> {
  const data = encounterPatchInput.parse(input);
  return withTransaction(db, async (client) => {
    const current = await getEncounter(client, data.id);
    if (!current) throw new AppError("NOT_FOUND", "Cette rencontre est introuvable.");
    const contextId = "contextId" in data ? await checkContext(client, data.contextId) : current.contextId;
    await client.query(
      `UPDATE crm_encounters SET occurred_at = $2, approximate = $3, place = $4, context_id = $5, reason = $6, note = $7 WHERE id = $1`,
      [
        data.id,
        data.occurredAt ? new Date(data.occurredAt) : current.occurredAt,
        data.approximate ?? current.approximate,
        "place" in data ? (data.place ?? null) : current.place,
        contextId,
        "reason" in data ? (data.reason ?? null) : current.reason,
        "note" in data ? (data.note ?? null) : current.note,
      ],
    );
    await emitEvent(client, { type: "crm.encounter_changed", actor, payload: { what: "updated" } });
    return (await getEncounter(client, data.id))!;
  });
}

/**
 * Retirer une personne d'une rencontre (la rencontre disparaît avec sa dernière personne). La présence
 * consignée sur l'événement reste : elle se corrige dans la fiche de l'événement.
 */
export async function removeFromEncounter(db: Queryable, input: { id: string; personId: string }, actor: Actor) {
  const data = z.strictObject({ id: z.uuid(), personId: z.uuid() }).parse(input);
  return withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM crm_encounter_people WHERE encounter_id = $1 AND person_id = $2`, [
      data.id,
      data.personId,
    ]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "Cette rencontre est introuvable.");
    const left = await client.query(
      `DELETE FROM crm_encounters x WHERE x.id = $1
       AND NOT EXISTS (SELECT 1 FROM crm_encounter_people p WHERE p.encounter_id = x.id)`,
      [data.id],
    );
    await emitEvent(client, { type: "crm.encounter_changed", actor, payload: { what: left.rowCount ? "deleted" : "person_removed" } });
    return { deleted: Boolean(left.rowCount) };
  });
}

// ── Lecture de la rencontre : ce que l'agenda et les messages établissent, sans rien marquer lu ─────────

export type EncounterCandidate = {
  eventId: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  contextId: string | null;
  /** Les autres personnes du carnet invitées ou reliées : à cocher, jamais ajoutées d'office. */
  others: { id: string; name: string }[];
};

export type EncounterDraft = {
  candidates: EncounterCandidate[];
  /** Messages directs échangés avec la personne pendant la période : des nombres, jamais un contenu. */
  messages: { platform: string; count: number; lastAt: Date }[];
};

/**
 * Préremplir « Je l'ai croisé » à partir de l'agenda (rendez-vous de la personne dans les deux derniers jours
 * et jusqu'à l'heure qui vient) et des messages directs de la période. Rien n'est marqué lu ; un créneau prévu ne
 * prouve ni la durée réelle ni la présence, et plusieurs correspondances sont proposées au choix.
 */
export async function encounterDraft(db: Queryable, personId: string, now = new Date()): Promise<EncounterDraft> {
  if (!z.uuid().safeParse(personId).success) return { candidates: [], messages: [] };
  const from = new Date(now.getTime() - 48 * 3_600_000);
  const events = await personEvents(db, personId, from, new Date(now.getTime() + 3_600_000), 10);
  const list = [...events.past, ...events.upcoming];
  const details = list.length
    ? (
        await db.query<{ item_id: string; starts_at: Date; ends_at: Date; location: string | null; context_id: string | null }>(
          `SELECT o.event_item_id AS item_id, o.starts_at, o.ends_at, e.location, i.context_id
             FROM calendar_occurrences o JOIN calendar_events e ON e.item_id = o.event_item_id JOIN items i ON i.id = e.item_id
            WHERE o.event_item_id = ANY($1::uuid[]) AND o.starts_at BETWEEN $2 AND $3`,
          [list.map((e) => e.id), from, new Date(now.getTime() + 3_600_000)],
        )
      ).rows
    : [];
  const candidates: EncounterCandidate[] = [];
  for (const e of list) {
    const d = details.find((x) => x.item_id === e.id && x.starts_at.getTime() === e.start.getTime());
    const others = (await eventPeople(db, e.id)).filter((p) => p.id !== personId).map((p) => ({ id: p.id, name: p.name }));
    candidates.push({
      eventId: e.id,
      title: e.title,
      start: e.start,
      end: d?.ends_at ?? e.start,
      allDay: e.allDay,
      location: d?.location ?? null,
      contextId: d?.context_id ?? null,
      others,
    });
  }
  candidates.sort((a, b) => Math.abs(now.getTime() - a.start.getTime()) - Math.abs(now.getTime() - b.start.getTime()));
  const messages = (
    await db.query<{ platform: string; count: number; last_at: Date }>(
      `SELECT a.platform, count(*)::int AS count, max(m.sent_at) AS last_at
         FROM message_entries m JOIN message_threads t ON t.id = m.thread_id JOIN message_accounts a ON a.id = t.account_id
        WHERE t.person_id = $1 AND t.kind = 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL
          AND m.deleted_at IS NULL AND m.sent_at BETWEEN $2 AND $3
        GROUP BY a.platform ORDER BY max(m.sent_at) DESC`,
      [personId, from, now],
    )
  ).rows.map((r) => ({ platform: r.platform, count: r.count, lastAt: r.last_at }));
  return { candidates, messages };
}
