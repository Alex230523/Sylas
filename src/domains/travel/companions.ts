import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";

/**
 * Accompagnants d'un voyage (atlas, fonction D) : une personne du carnet,
 * pour tout le voyage ou pour une étape. C'est toujours Alex qui le note : un
 * événement commun, un mail ou une photo ne prouvent pas un séjour partagé,
 * et SYLAS ne le déduit jamais.
 */
export type TripCompanion = {
  id: string;
  personId: string;
  name: string;
  /** L'étape concernée ; `null` : tout le voyage. */
  stopId: string | null;
  stopName: string | null;
  confirmedOn: string;
};

export const companionInputSchema = z.object({ personId: z.uuid(), stopId: z.uuid().nullish() });

export async function tripCompanions(db: Queryable, tripId: string): Promise<TripCompanion[]> {
  if (!z.uuid().safeParse(tripId).success) return [];
  return (
    await db.query<TripCompanion>(
      `SELECT c.id::text, pi.id::text AS "personId", pi.title AS name, c.stop_id::text AS "stopId", si.title AS "stopName",
              to_char(c.confirmed_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS "confirmedOn"
         FROM trip_companions c
         JOIN crm_people p ON p.item_id = c.person_id
         JOIN items pi ON pi.id = coalesce(p.merged_into, p.item_id)
         LEFT JOIN trip_stops s ON s.id = c.stop_id LEFT JOIN items si ON si.id = s.place_id
        WHERE c.trip_id = $1 AND pi.archived_at IS NULL
        ORDER BY pi.title, si.title NULLS FIRST, c.id`,
      [tripId],
    )
  ).rows;
}

/** Les personnes du carnet qu'on peut noter comme accompagnantes (nom seulement). */
export async function companionCandidates(db: Queryable): Promise<{ id: string; name: string }[]> {
  return (
    await db.query<{ id: string; name: string }>(
      `SELECT p.item_id::text AS id, i.title AS name FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete'
        ORDER BY i.title, p.item_id LIMIT 3000`,
    )
  ).rows;
}

export async function addCompanion(
  db: Queryable,
  tripId: string,
  input: z.input<typeof companionInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = companionInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const trip = await client.query(
      `SELECT 1 FROM trips t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL`,
      [tripId],
    );
    if (!trip.rowCount) throw new AppError("NOT_FOUND", "voyage introuvable");
    const person = await client.query(
      `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL AND p.merged_into IS NULL`,
      [data.personId],
    );
    if (!person.rowCount) throw new AppError("NOT_FOUND", "personne introuvable");
    if (data.stopId) {
      const stop = await client.query(`SELECT 1 FROM trip_stops WHERE id = $1 AND trip_id = $2`, [data.stopId, tripId]);
      if (!stop.rowCount) throw new AppError("NOT_FOUND", "étape introuvable");
    }
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO trip_companions (trip_id, person_id, stop_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id::text`,
      [tripId, data.personId, data.stopId ?? null],
    );
    const id = inserted.rows[0]?.id;
    if (!id) throw new AppError("CONFLICT", "cette personne est déjà notée pour ce voyage ou cette étape");
    // Qui et où ne sont pas dans l'événement : le voyage suffit à le retrouver.
    await emitEvent(client, { type: "travel.companion_changed", actor, itemId: tripId, payload: { action: "added" } });
    return id;
  });
}

export async function removeCompanion(db: Queryable, tripId: string, companionId: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(companionId).success) throw new AppError("NOT_FOUND", "accompagnant introuvable");
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM trip_companions WHERE id = $1 AND trip_id = $2`, [companionId, tripId]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "accompagnant introuvable");
    await emitEvent(client, { type: "travel.companion_changed", actor, itemId: tripId, payload: { action: "removed" } });
    await audit(client, { actor, action: "travel.companion_removed", target: tripId });
  });
}
