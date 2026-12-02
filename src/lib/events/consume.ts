import { withTransaction, type Pool, type PoolClient } from "../db";

/**
 * Lecture du journal d'événements par un « consommateur » (notifications
 * push aujourd'hui, automatisations au lot 2), dans l'ordre et sans trou.
 *
 * Pourquoi pas simplement « id > dernier id lu » ? Parce que les identifiants
 * sont attribués au début des transactions mais visibles à leur fin : une
 * transaction lente peut valider l'événement 10 APRÈS que l'événement 11 a été
 * lu, et un curseur « id > 11 » le sauterait pour toujours.
 *
 * Solution : chaque événement note la transaction qui l'a écrit (tx_id). On ne
 * lit que les événements des transactions plus anciennes que la plus vieille
 * transaction encore ouverte (pg_snapshot_xmin), dans l'ordre (tx_id, id).
 * Toute transaction pas encore visible aura forcément un tx_id plus grand :
 * aucun événement ne peut plus « apparaître derrière » le curseur.
 *
 * Garantie : chaque événement est traité AU MOINS une fois. Le traitement et
 * l'avancée du curseur sont dans la même transaction ; si le traitement
 * échoue, rien n'avance et le lot sera relu. Un consommateur doit donc être
 * idempotent (ex. une notification push déjà envoyée est repérée par pushed_at).
 */
export type ConsumedEvent = {
  id: string;
  txId: string;
  type: string;
  actor: string;
  itemId: string | null;
  occurredAt: Date;
  payload: Record<string, unknown>;
};

export type EventHandler = (event: ConsumedEvent, client: PoolClient) => Promise<void>;

/** Traite le prochain lot d'événements. Retourne le nombre d'événements traités. */
export async function consumeEvents(pool: Pool, consumer: string, handler: EventHandler, batchSize = 100): Promise<number> {
  return withTransaction(pool, async (client) => {
    await client.query(`INSERT INTO event_cursors (consumer) VALUES ($1) ON CONFLICT (consumer) DO NOTHING`, [consumer]);
    // Verrou de ligne : deux workers ne traitent jamais le même lot en parallèle.
    const cursor = (
      await client.query<{ last_tx_id: string; last_event_id: string }>(
        `SELECT last_tx_id::text, last_event_id::text FROM event_cursors WHERE consumer = $1 FOR UPDATE`,
        [consumer],
      )
    ).rows[0]!;
    const events = await client.query<{
      id: string;
      tx_id: string;
      type: string;
      actor: string;
      item_id: string | null;
      occurred_at: Date;
      payload: Record<string, unknown>;
    }>(
      `SELECT id::text, tx_id::text, type, actor, item_id, occurred_at, payload
         FROM events
        WHERE (tx_id, id) > ($1::xid8, $2::bigint)
          AND tx_id < pg_snapshot_xmin(pg_current_snapshot())
        ORDER BY events.tx_id, events.id
        LIMIT $3`,
      [cursor.last_tx_id, cursor.last_event_id, batchSize],
    );
    for (const row of events.rows) {
      await handler(
        {
          id: row.id,
          txId: row.tx_id,
          type: row.type,
          actor: row.actor,
          itemId: row.item_id,
          occurredAt: row.occurred_at,
          payload: row.payload,
        },
        client,
      );
    }
    const last = events.rows.at(-1);
    if (last) {
      await client.query(
        `UPDATE event_cursors SET last_tx_id = $2::xid8, last_event_id = $3::bigint, updated_at = now() WHERE consumer = $1`,
        [consumer, last.tx_id, last.id],
      );
    }
    return events.rows.length;
  });
}

/** Traite tous les lots disponibles (s'arrête quand le journal est rattrapé). */
export async function drainEvents(pool: Pool, consumer: string, handler: EventHandler, batchSize = 100): Promise<number> {
  let total = 0;
  for (;;) {
    const count = await consumeEvents(pool, consumer, handler, batchSize);
    total += count;
    if (count < batchSize) return total;
  }
}
