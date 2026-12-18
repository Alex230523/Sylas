import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { isSlotKey, pairKey } from "../../lib/overlaps";

/**
 * Les chevauchements qu'Alex a acceptés (plan unique 15) : une ligne par paire
 * d'occurrences, sans titre. Réactiver l'alerte retire la ligne.
 */
const slotKeySchema = z.string().max(190).refine(isSlotKey, "occurrence inconnue");

export const overlapAcceptSchema = z
  .object({ first: slotKeySchema, second: slotKeySchema })
  .refine((v) => v.first !== v.second, "deux occurrences différentes");
export const overlapReactivateSchema = z.object({ pair: z.string().min(10).max(400) });

/** « Garder les deux cette fois » : cette paire-là, et elle seule, n'alerte plus. */
export async function acceptOverlap(db: Queryable, input: z.output<typeof overlapAcceptSchema>, actor: Actor): Promise<string> {
  const key = pairKey(input.first, input.second);
  const [first, second] = key.split("|") as [string, string];
  await withTransaction(db, async (client) => {
    const inserted = await client.query(
      `INSERT INTO overlap_acceptances (pair_key, first_key, second_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [key, first, second],
    );
    if (inserted.rowCount) await emitEvent(client, { type: "calendar.overlap_accepted", actor, payload: {} });
  });
  return key;
}

/** « Réactiver l'alerte » : la paire alerte de nouveau. */
export async function reactivateOverlap(db: Queryable, input: z.output<typeof overlapReactivateSchema>, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM overlap_acceptances WHERE pair_key = $1`, [input.pair]);
    if (removed.rowCount) await emitEvent(client, { type: "calendar.overlap_reactivated", actor, payload: {} });
  });
}

/** Les paires acceptées parmi des occurrences données (la semaine affichée). */
export async function acceptedOverlaps(db: Queryable, slotKeys: readonly string[]): Promise<Set<string>> {
  if (!slotKeys.length) return new Set();
  const rows = await db.query<{ pair_key: string }>(
    `SELECT pair_key FROM overlap_acceptances WHERE first_key = ANY($1::text[]) AND second_key = ANY($1::text[])`,
    [[...new Set(slotKeys)]],
  );
  return new Set(rows.rows.map((r) => r.pair_key));
}

/**
 * « Ignorer cette proposition » (plan unique 16) : SYLAS ne propose plus de
 * régler cette paire, mais le chevauchement reste signalé dans la semaine et
 * l'agenda — c'est la différence avec `acceptOverlap`.
 */
export async function dismissOverlapSuggestion(db: Queryable, input: z.output<typeof overlapAcceptSchema>, actor: Actor): Promise<string> {
  const key = pairKey(input.first, input.second);
  const [first, second] = key.split("|") as [string, string];
  await withTransaction(db, async (client) => {
    const inserted = await client.query(
      `INSERT INTO overlap_suggestion_dismissals (pair_key, first_key, second_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [key, first, second],
    );
    if (inserted.rowCount) await emitEvent(client, { type: "calendar.overlap_suggestion_dismissed", actor, payload: {} });
  });
  return key;
}

/** Les propositions ignorées parmi des occurrences données (la semaine affichée). */
export async function dismissedOverlapSuggestions(db: Queryable, slotKeys: readonly string[]): Promise<Set<string>> {
  if (!slotKeys.length) return new Set();
  const rows = await db.query<{ pair_key: string }>(
    `SELECT pair_key FROM overlap_suggestion_dismissals WHERE first_key = ANY($1::text[]) AND second_key = ANY($1::text[])`,
    [[...new Set(slotKeys)]],
  );
  return new Set(rows.rows.map((r) => r.pair_key));
}

/**
 * Les rendez-vous « flexibles » parmi ceux donnés : reliés à une habitude
 * (la salle), ou rangés dans la casquette Sport ou l'une de ses filles. Un
 * chevauchement avec l'un d'eux n'est qu'un avertissement discret.
 */
export async function flexibleEvents(db: Queryable, eventIds: readonly string[]): Promise<Set<string>> {
  if (!eventIds.length) return new Set();
  const rows = await db.query<{ item_id: string }>(
    `SELECT e.item_id FROM calendar_events e
       JOIN items i ON i.id = e.item_id
       LEFT JOIN contexts c ON c.id = i.context_id
      WHERE e.item_id = ANY($1::uuid[]) AND (e.habit_id IS NOT NULL OR i.context_id = 'sport' OR c.parent_id = 'sport')`,
    [[...new Set(eventIds)]],
  );
  return new Set(rows.rows.map((r) => r.item_id));
}
