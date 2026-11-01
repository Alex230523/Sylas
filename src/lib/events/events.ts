import type { Queryable } from "../db";
import type { Actor } from "../audit/audit";
import { EVENT_SCHEMAS, type EventPayload, type EventType } from "./catalog";

/**
 * Écriture et lecture du journal d'événements.
 *
 * `emitEvent` s'appelle DANS la même transaction que la modification qu'il
 * décrit (élément créé, lien ajouté…) : si la transaction échoue, l'événement
 * disparaît avec elle, et inversement aucun changement n'existe sans son
 * événement. C'est ce qui permettra aux automatisations du lot 2 de ne rien
 * rater et de ne rien inventer.
 */
export type NewEvent<T extends EventType> = {
  type: T;
  actor: Actor;
  itemId?: string | null;
  payload: EventPayload<T>;
};

export async function emitEvent<T extends EventType>(db: Queryable, event: NewEvent<T>): Promise<string> {
  const payload = EVENT_SCHEMAS[event.type].parse(event.payload);
  const result = await db.query<{ id: string }>(
    `INSERT INTO events (type, actor, item_id, payload) VALUES ($1, $2, $3, $4) RETURNING id::text`,
    [event.type, event.actor, event.itemId ?? null, JSON.stringify(payload)],
  );
  return result.rows[0]!.id;
}

export type EventRow = {
  id: string;
  occurred_at: Date;
  type: string;
  actor: string;
  item_id: string | null;
  item_title: string | null;
  payload: Record<string, unknown>;
};

/** Événements les plus récents d'abord, avec le titre de l'élément concerné. */
export async function listEvents(
  db: Queryable,
  options: { limit?: number; beforeId?: string; type?: string; itemId?: string } = {},
): Promise<EventRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const result = await db.query<EventRow>(
    `SELECT e.id::text, e.occurred_at, e.type, e.actor, e.item_id, i.title AS item_title, e.payload
       FROM events e
       LEFT JOIN items i ON i.id = e.item_id
      WHERE ($1::bigint IS NULL OR e.id < $1::bigint)
        AND ($2::text IS NULL OR e.type = $2)
        AND ($3::uuid IS NULL OR e.item_id = $3)
      ORDER BY e.id DESC
      LIMIT $4`,
    [options.beforeId ?? null, options.type ?? null, options.itemId ?? null, limit],
  );
  return result.rows;
}
