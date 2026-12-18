import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";

/**
 * « SYLAS a remarqué » sur Aujourd'hui (plan unique 11) : chaque remarque peut
 * être acceptée (on suit son lien) ou écartée pour la journée. Seul le code de
 * la remarque est gardé, jamais son texte. L'arrivée à la salle à confirmer a
 * déjà ses propres gestes (`sport.workout.confirm` / `dismiss`).
 */
export const REMARKS = ["seance-allegee", "a-classer"] as const;
export type RemarkKey = (typeof REMARKS)[number];

export const dismissRemarkSchema = z.object({ remark: z.enum(REMARKS) });

/** Écarte une remarque jusqu'à demain. L'écarter deux fois ne fait rien de plus. */
export async function dismissRemark(
  db: Queryable,
  input: z.output<typeof dismissRemarkSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  await withTransaction(db, async (client) => {
    const inserted = await client.query(`INSERT INTO remark_dismissals (remark, day) VALUES ($1, $2::date) ON CONFLICT DO NOTHING`, [
      input.remark,
      today,
    ]);
    if (inserted.rowCount) await emitEvent(client, { type: "assistant.remark_dismissed", actor, payload: { remark: input.remark } });
  });
}

/** Les remarques écartées pour ce jour. */
export async function dismissedRemarks(db: Queryable, day: string): Promise<Set<RemarkKey>> {
  const rows = await db.query<{ remark: RemarkKey }>(`SELECT remark FROM remark_dismissals WHERE day = $1::date`, [day]);
  return new Set(rows.rows.map((r) => r.remark));
}
