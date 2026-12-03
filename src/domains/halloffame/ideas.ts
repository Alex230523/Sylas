import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { listBucket, type BucketItem } from "./bucket";

/**
 * Idée du mois (ADR 0031) : le 1er du mois, une ligne de la bucket list est
 * proposée selon la saison et l'agenda. Claude (Haiku) choisit parmi les
 * lignes à faire et dit pourquoi ; sans clé ou en panne, SYLAS choisit seul.
 * Une ligne proposée dans les six derniers mois n'est pas reproposée.
 */
export type MonthlyIdea = {
  month: string;
  goalId: string;
  title: string;
  done: boolean;
  reason: string | null;
  source: "claude" | "sylas";
};

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "mois attendu au format AAAA-MM");

export async function getMonthlyIdea(db: Queryable, month: string): Promise<MonthlyIdea | null> {
  const row = (
    await db.query<{
      month: string;
      goal_item_id: string;
      title: string;
      metadata: Record<string, unknown>;
      reason: string | null;
      source: "claude" | "sylas";
    }>(
      `SELECT m.month, m.goal_item_id, i.title, i.metadata, m.reason, m.source
         FROM monthly_ideas m JOIN items i ON i.id = m.goal_item_id
        WHERE m.month = $1 AND i.archived_at IS NULL`,
      [monthSchema.parse(month)],
    )
  ).rows[0];
  return row
    ? {
        month: row.month,
        goalId: row.goal_item_id,
        title: row.title,
        done: row.metadata.done === true,
        reason: row.reason,
        source: row.source,
      }
    : null;
}

function monthsBefore(month: string, count: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) - count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Lignes à faire qui n'ont pas été proposées dans les six mois avant `month`. */
export async function ideaCandidates(db: Queryable, month: string): Promise<BucketItem[]> {
  const recent = new Set(
    (
      await db.query<{ goal_item_id: string }>(`SELECT goal_item_id FROM monthly_ideas WHERE month >= $1 AND month < $2`, [
        monthsBefore(month, 6),
        month,
      ])
    ).rows.map((r) => r.goal_item_id),
  );
  const open = (await listBucket(db)).filter((b) => !b.done);
  const fresh = open.filter((b) => !recent.has(b.id));
  // Une bucket list très courte : mieux vaut reproposer que ne rien proposer.
  return fresh.length ? fresh : open;
}

/** Choix sans IA : une ligne différente chaque mois, stable pour un mois donné. */
export function fallbackIdea(candidates: readonly BucketItem[], month: string): BucketItem | null {
  if (!candidates.length) return null;
  const [y, m] = month.split("-").map(Number) as [number, number];
  return candidates[(y * 12 + m) % candidates.length]!;
}

/** Garde l'idée du mois (une par mois : la première l'emporte). Retourne `false` si le mois en avait déjà une. */
export async function saveMonthlyIdea(
  db: Queryable,
  idea: { month: string; goalId: string; reason: string | null; source: "claude" | "sylas" },
  actor: Actor,
): Promise<boolean> {
  const month = monthSchema.parse(idea.month);
  return withTransaction(db, async (client) => {
    const known = await client.query(
      `SELECT 1 FROM items WHERE id = $1 AND kind = 'goal' AND metadata->>'list' = 'lore' AND archived_at IS NULL`,
      [idea.goalId],
    );
    if (!known.rowCount) throw new AppError("NOT_FOUND", "ligne de la bucket list introuvable");
    const inserted = await client.query(
      `INSERT INTO monthly_ideas (month, goal_item_id, reason, source) VALUES ($1, $2, $3, $4) ON CONFLICT (month) DO NOTHING`,
      [month, idea.goalId, idea.reason?.trim().slice(0, 300) || null, idea.source],
    );
    if (!inserted.rowCount) return false;
    await emitEvent(client, { type: "hof.idea_proposed", actor, itemId: idea.goalId, payload: { source: idea.source } });
    return true;
  });
}
