import { z } from "zod";
import { AppError } from "../../lib/errors";
import { foreignKeyConstraint, withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { circleSuggestions, loadCirclePeople, type CircleSuggestion } from "./circles";
import { eventParticipantEmails } from "./ics";

/**
 * Ce qui relie un rendez-vous au reste de SYLAS sans rien envoyer vers Apple
 * Calendar (plan unique, étape 03) : sa casquette choisie par Alex, son
 * habitude, les personnes du carnet qu'il concerne.
 */

const eventId = z.uuid();

async function lockEventItem(db: Queryable, id: string): Promise<{ contextId: string | null }> {
  if (!eventId.safeParse(id).success) throw new AppError("NOT_FOUND");
  const row = (
    await db.query<{ context_id: string | null }>(
      `SELECT i.context_id FROM items i JOIN calendar_events e ON e.item_id = i.id
        WHERE i.id = $1 AND i.archived_at IS NULL FOR UPDATE OF i`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "rendez-vous introuvable");
  return { contextId: row.context_id };
}

export const eventContextSchema = z.object({
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(40)
    .nullable(),
});

/**
 * Le choix d'Alex : la casquette d'un rendez-vous, prioritaire sur celle de
 * son calendrier et sur le rangement par cercle. Rien ne part vers Apple
 * Calendar (une casquette n'y existe pas) et la synchronisation ne la défait
 * plus. Marqué comme « rangé » pour que la règle des cercles n'y revienne pas.
 */
export async function setEventContext(db: Queryable, id: string, input: z.input<typeof eventContextSchema>, actor: Actor): Promise<void> {
  const { contextId } = eventContextSchema.parse(input);
  await withTransaction(db, async (client) => {
    const current = await lockEventItem(client, id);
    if (contextId !== null) {
      const known = (await client.query(`SELECT 1 FROM contexts WHERE id = $1 AND archived_at IS NULL`, [contextId])).rowCount;
      if (!known) throw new AppError("INVALID_INPUT", "casquette introuvable");
    }
    if (current.contextId === contextId) return;
    await client.query(`UPDATE items SET context_id = $2 WHERE id = $1`, [id, contextId]);
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: ["context"] } });
    await emitEvent(client, { type: "calendar.event_classified", actor, itemId: id, payload: { contextId, via: "manual" } });
  });
}

export const eventHabitSchema = z.object({ habitId: z.uuid().nullable() });

/**
 * Relier explicitement un rendez-vous à une habitude (« Basic-Fit » → « Salle
 * 1 h ») ; `null` défait le lien. Une série répétée est reliée toute entière ;
 * cocher reste un geste du jour (une coche par habitude et par jour).
 */
export async function linkEventHabit(db: Queryable, id: string, input: z.input<typeof eventHabitSchema>, actor: Actor): Promise<void> {
  const { habitId } = eventHabitSchema.parse(input);
  await withTransaction(db, async (client) => {
    await lockEventItem(client, id);
    if (habitId !== null) {
      const active = (await client.query(`SELECT 1 FROM habits WHERE id = $1 AND archived_at IS NULL`, [habitId])).rowCount;
      if (!active) throw new AppError("INVALID_INPUT", "habitude introuvable");
    }
    try {
      const changed = await client.query(`UPDATE calendar_events SET habit_id = $2 WHERE item_id = $1 AND habit_id IS DISTINCT FROM $2`, [
        id,
        habitId,
      ]);
      if (!changed.rowCount) return;
    } catch (error) {
      if (foreignKeyConstraint(error)) throw new AppError("INVALID_INPUT", "habitude introuvable");
      throw error;
    }
    await emitEvent(client, { type: "calendar.event_habit_linked", actor, itemId: id, payload: { linked: habitId !== null } });
  });
}

/** L'habitude reliée explicitement à chaque rendez-vous donné (pour le fil d'Aujourd'hui et la fiche). */
export async function linkedHabits(db: Queryable, eventIds: readonly string[]): Promise<Map<string, string>> {
  if (!eventIds.length) return new Map();
  const rows = await db.query<{ item_id: string; habit_id: string }>(
    `SELECT e.item_id, e.habit_id FROM calendar_events e JOIN habits h ON h.id = e.habit_id AND h.archived_at IS NULL
      WHERE e.item_id = ANY($1::uuid[])`,
    [[...new Set(eventIds)]],
  );
  return new Map(rows.rows.map((r) => [r.item_id, r.habit_id]));
}

export type EventPerson = { id: string; name: string; how: "invité" | "lié" };

/**
 * Les personnes du carnet qu'un rendez-vous concerne : invitées (une de leurs
 * adresses est dans l'invitation) ou reliées dans SYLAS (« Concerne »). Jamais
 * tout un cercle : seulement qui est réellement nommé.
 */
export async function eventPeople(db: Queryable, id: string): Promise<EventPerson[]> {
  const event = (await db.query<{ ics: string }>(`SELECT ics FROM calendar_events WHERE item_id = $1`, [id])).rows[0];
  if (!event) return [];
  let invited: string[] = [];
  try {
    invited = eventParticipantEmails(event.ics).map((e) => e.toLowerCase());
  } catch {
    invited = [];
  }
  const rows = await db.query<{ id: string; title: string; linked: boolean; invited: boolean }>(
    `SELECT i.id, i.title,
            EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = $1 AND l.to_item_id = i.id) OR (l.to_item_id = $1 AND l.from_item_id = i.id)) AS linked,
            EXISTS (SELECT 1 FROM crm_emails e WHERE e.person_item_id = i.id AND lower(e.email) = ANY($2::text[])) AS invited
       FROM items i
      WHERE i.kind = 'person' AND i.archived_at IS NULL
        AND (EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = $1 AND l.to_item_id = i.id) OR (l.to_item_id = $1 AND l.from_item_id = i.id))
             OR EXISTS (SELECT 1 FROM crm_emails e WHERE e.person_item_id = i.id AND lower(e.email) = ANY($2::text[])))
      ORDER BY i.title`,
    [id, invited],
  );
  return rows.rows.map((r) => ({ id: r.id, name: r.title, how: r.invited ? "invité" : "lié" }));
}

export type PersonEvent = { id: string; title: string; start: Date; allDay: boolean; how: "invité" | "lié" };

/**
 * Les rendez-vous d'une personne, autour d'aujourd'hui : ceux où elle est
 * invitée (ses adresses) et ceux qui lui sont reliés dans SYLAS. Une série
 * répétée compte par occurrence ; un rendez-vous archivé ou annulé, non.
 */
export async function personEvents(
  db: Queryable,
  personId: string,
  from: Date,
  to: Date,
  limit = 20,
): Promise<{ upcoming: PersonEvent[]; past: PersonEvent[] }> {
  const emails = (
    await db.query<{ email: string }>(`SELECT lower(email) AS email FROM crm_emails WHERE person_item_id = $1`, [personId])
  ).rows.map((r) => r.email);
  const rows = await db.query<{ id: string; title: string; starts_at: Date; all_day: boolean; ics: string; linked: boolean }>(
    `SELECT DISTINCT ON (o.event_item_id, o.starts_at) o.event_item_id AS id, coalesce(o.title, i.title) AS title, o.starts_at,
            e.all_day, e.ics,
            EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = i.id AND l.to_item_id = $1) OR (l.to_item_id = i.id AND l.from_item_id = $1)) AS linked
       FROM calendar_occurrences o
       JOIN calendar_events e ON e.item_id = o.event_item_id
       JOIN items i ON i.id = e.item_id
      WHERE o.starts_at >= $2 AND o.starts_at < $3 AND i.archived_at IS NULL AND e.status <> 'cancelled'
        AND e.sync_state <> 'pending_delete'
        AND (EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = i.id AND l.to_item_id = $1) OR (l.to_item_id = i.id AND l.from_item_id = $1))
             OR (cardinality($4::text[]) > 0 AND e.ics ILIKE '%mailto:%'))
      ORDER BY o.event_item_id, o.starts_at`,
    [personId, from, to, emails],
  );
  const now = Date.now();
  const found: PersonEvent[] = [];
  for (const r of rows.rows) {
    let invited = false;
    if (!r.linked || emails.length) {
      try {
        invited = eventParticipantEmails(r.ics).some((e) => emails.includes(e.toLowerCase()));
      } catch {
        invited = false;
      }
    }
    if (!r.linked && !invited) continue;
    found.push({ id: r.id, title: r.title, start: r.starts_at, allDay: r.all_day, how: invited ? "invité" : "lié" });
  }
  found.sort((a, b) => a.start.getTime() - b.start.getTime());
  return {
    upcoming: found.filter((e) => e.start.getTime() >= now).slice(0, limit),
    past: found
      .filter((e) => e.start.getTime() < now)
      .reverse()
      .slice(0, limit),
  };
}

/**
 * Ce que la fiche d'un rendez-vous suggère quand il est resté dans « Perso »
 * (ou sans casquette) et qu'Alex n'a rien choisi : les cercles des personnes
 * invitées ou nommées, chacun avec son motif. Vide sinon — le rangement
 * automatique a alors déjà tranché, ou rien ne permet de le faire.
 */
export async function eventContextSuggestions(db: Queryable, id: string): Promise<CircleSuggestion[]> {
  const row = (
    await db.query<{ title: string; ics: string; context_id: string | null; decided: boolean }>(
      `SELECT i.title, e.ics, i.context_id,
              EXISTS (SELECT 1 FROM events ev WHERE ev.item_id = i.id AND ev.type = 'calendar.event_classified') AS decided
         FROM items i JOIN calendar_events e ON e.item_id = i.id WHERE i.id = $1 AND i.archived_at IS NULL`,
      [id],
    )
  ).rows[0];
  if (!row || row.decided || (row.context_id !== null && row.context_id !== "perso")) return [];
  const available = new Set(
    (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE archived_at IS NULL AND parent_id = 'perso'`)).rows.map((r) => r.id),
  );
  const people = await loadCirclePeople(db, { strict: false, available });
  let invited: string[] = [];
  try {
    invited = eventParticipantEmails(row.ics);
  } catch {
    invited = [];
  }
  return circleSuggestions(row.title, invited, people);
}
