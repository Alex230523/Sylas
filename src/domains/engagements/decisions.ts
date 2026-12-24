import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { DECISION_STATES, decisionsOf, type Decision, type DecisionState } from "./detect";
import { messageTexts } from "./sources";

/** Infos → Décisions (Communication V7, MSG9, étape 12C) : l'historique d'une conversation et les corrections d'Alex. */
export const DECISION_DAYS = 365;

export async function decisionMarks(db: Queryable, entryIds: readonly string[]): Promise<Map<string, DecisionState | null>> {
  if (!entryIds.length) return new Map();
  const rows = (
    await db.query<{ entry_id: string; state: DecisionState | "aucune" }>(
      "SELECT entry_id, state FROM message_decision_marks WHERE entry_id = ANY($1)",
      [entryIds],
    )
  ).rows;
  return new Map(rows.map((r) => [r.entry_id, r.state === "aucune" ? null : r.state]));
}

export async function threadDecisions(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  now = new Date(),
): Promise<{ decisions: Decision[]; hidden: boolean; partial: boolean }> {
  const thread = (
    await db.query<{ hidden: boolean }>("SELECT private_mode OR excluded_at IS NOT NULL AS hidden FROM message_threads WHERE id = $1", [
      threadId,
    ])
  ).rows[0];
  if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
  // Mode privé : la conversation se lit, rien n'en est tiré.
  if (thread.hidden) return { decisions: [], hidden: true, partial: false };
  const { texts, partial } = await messageTexts(db, keys, { since: new Date(now.getTime() - DECISION_DAYS * 86_400_000), threadId });
  const marks = await decisionMarks(
    db,
    texts.map((t) => t.ref.id),
  );
  const decisions = decisionsOf(
    texts.map((t) => ({ id: t.ref.id, author: t.mine ? null : t.who, at: t.at, text: t.text })),
    marks,
  );
  return { decisions: decisions.reverse(), hidden: false, partial };
}

export const decisionMarkInput = z.strictObject({
  entryId: z.uuid(),
  /** « aucune » : ce n'est pas une décision ; `null` : reprendre ce que SYLAS a lu. */
  state: z.enum([...DECISION_STATES, "aucune"]).nullable(),
});

export async function markDecision(db: Queryable, input: z.input<typeof decisionMarkInput>, actor: Actor) {
  const data = decisionMarkInput.parse(input);
  return withTransaction(db, async (client) => {
    const entry = await client.query(
      `SELECT 1 FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
        WHERE e.id = $1 AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode`,
      [data.entryId],
    );
    if (!entry.rowCount) throw new AppError("NOT_FOUND", "Ce message n'existe plus.");
    if (data.state === null) await client.query("DELETE FROM message_decision_marks WHERE entry_id = $1", [data.entryId]);
    else
      await client.query(
        `INSERT INTO message_decision_marks (entry_id, state) VALUES ($1, $2)
         ON CONFLICT (entry_id) DO UPDATE SET state = EXCLUDED.state, marked_at = now()`,
        [data.entryId, data.state],
      );
    await emitEvent(client, { type: "engagements.changed", actor, payload: { what: "decision", state: data.state ?? "relue" } });
    return { saved: true };
  });
}
