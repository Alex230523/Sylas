import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { createTaskLinkedTo } from "../tasks/tasks";
import { summarize, type ObjectiveCard, type Summary } from "./format";
import { loadObjectives } from "./overview";

/**
 * Pilotage des objectifs (ADR 0078) : où en est chaque objectif face au temps,
 * sa prochaine action, et un bilan par mois.
 *
 * - La prochaine action d'un objectif est une **tâche** reliée à lui : la
 *   première encore ouverte, par échéance. Elle se crée ici ou dans Tâches.
 * - Un bilan garde ce qu'Alex retient du mois et la photo des objectifs ce
 *   jour-là. Un événement dit qu'un bilan a été noté, jamais ce qu'il contient.
 */
export type PaceGroup = "watch" | "on_track" | "ahead" | "unmeasured";
export const PACE_GROUPS: Record<PaceGroup, string> = {
  watch: "En retard",
  on_track: "Dans les temps",
  ahead: "En avance",
  unmeasured: "Sans mesure",
};
export const PACE_GROUP_IDS = Object.keys(PACE_GROUPS) as PaceGroup[];

/** Le groupe d'un objectif en cours : en retard (ou échéance passée), dans les temps, en avance, sans mesure. */
export function paceGroup(card: ObjectiveCard): PaceGroup {
  if (card.pace === "behind" || card.pace === "late") return "watch";
  if (card.pace === "ahead" || card.pace === "done") return "ahead";
  if (card.pace === "on_track" || card.pace === "upcoming") return "on_track";
  return "unmeasured";
}

export type NextAction = { taskId: string; title: string; dueOn: string | null };

/** Les éléments qui sont des objectifs : une prochaine action ne se pose que sur eux. */
const OBJECTIVE_KINDS = ["goal", "learning", "career_goal", "finance_goal"];

/** La prochaine action de chaque objectif : sa première tâche reliée encore ouverte, par échéance. */
export async function nextActions(db: Queryable, itemIds: readonly string[]): Promise<Map<string, NextAction>> {
  if (itemIds.length === 0) return new Map();
  const rows = (
    await db.query<{ objective_id: string; task_id: string; title: string; due_on: string | null }>(
      `SELECT DISTINCT ON (o.id) o.id AS objective_id, t.item_id AS task_id, ti.title, t.due_on::text
         FROM unnest($1::uuid[]) AS o(id)
         JOIN item_links l ON l.from_item_id = o.id OR l.to_item_id = o.id
         JOIN tasks t ON t.item_id = CASE WHEN l.from_item_id = o.id THEN l.to_item_id ELSE l.from_item_id END
                     AND t.status NOT IN ('done', 'cancelled')
         JOIN items ti ON ti.id = t.item_id AND ti.archived_at IS NULL
        ORDER BY o.id, t.due_on NULLS LAST, ti.created_at`,
      [itemIds],
    )
  ).rows;
  return new Map(rows.map((r) => [r.objective_id, { taskId: r.task_id, title: r.title, dueOn: r.due_on }]));
}

export const nextActionInputSchema = z.object({
  objectiveId: z.uuid(),
  title: z.string().trim().min(1, "action requise").max(500),
  dueOn: localDaySchema.nullish(),
});

/** Pose la prochaine action d'un objectif : une tâche « Prépare » cet objectif, visible dans Tâches. */
export async function addNextAction(db: Queryable, input: z.input<typeof nextActionInputSchema>, actor: Actor): Promise<string> {
  const data = nextActionInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const objective = (
      await client.query<{ context_id: string | null; kind: string }>(
        `SELECT context_id, kind FROM items WHERE id = $1 AND archived_at IS NULL`,
        [data.objectiveId],
      )
    ).rows[0];
    if (!objective || !OBJECTIVE_KINDS.includes(objective.kind)) throw new AppError("NOT_FOUND", "objectif introuvable");
    const task = await createTaskLinkedTo(
      client,
      { title: data.title, contextId: objective.context_id, dueOn: data.dueOn ?? null },
      { itemId: data.objectiveId, relation: "prepares" },
      actor,
    );
    await emitEvent(client, { type: "objective.next_action_set", actor, itemId: data.objectiveId, payload: { kind: objective.kind } });
    return task.id;
  });
}

export type Review = Summary & { month: string; note: string | null; reviewedOn: string };

type ReviewRow = {
  month: string;
  note: string | null;
  active: number;
  ahead: number;
  on_track: number;
  behind: number;
  late: number;
  achieved: number;
  reviewed_on: string;
};

const toReview = (r: ReviewRow): Review => ({
  month: r.month,
  note: r.note,
  active: r.active,
  ahead: r.ahead,
  onTrack: r.on_track,
  behind: r.behind,
  late: r.late,
  achieved: r.achieved,
  reviewedOn: r.reviewed_on,
});

/** Les bilans, du plus récent au plus ancien. */
export async function listReviews(db: Queryable, limit = 24): Promise<Review[]> {
  return (
    await db.query<ReviewRow>(
      `SELECT month::text, note, active, ahead, on_track, behind, late, achieved, reviewed_on::text
         FROM objective_reviews ORDER BY month DESC LIMIT $1`,
      [limit],
    )
  ).rows.map(toReview);
}

/** Le premier jour du mois d'un jour, et celui du mois d'avant. */
export function monthOf(day: string): string {
  return `${day.slice(0, 7)}-01`;
}
export function previousMonth(day: string): string {
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 2, 1));
  return date.toISOString().slice(0, 10);
}

export const reviewInputSchema = z.object({
  /** Le mois du bilan (son premier jour) ; vide : le mois en cours. */
  month: localDaySchema.nullish(),
  note: z
    .string()
    .trim()
    .max(5000)
    .nullish()
    .transform((v) => v || null),
});

/**
 * Note le bilan d'un mois : le mois en cours, ou le précédent tant qu'on est
 * dans le suivant. La photo des objectifs est celle du jour ; refaire le bilan
 * du même mois la remplace.
 */
export async function saveReview(
  db: Queryable,
  input: z.input<typeof reviewInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<Review> {
  const data = reviewInputSchema.parse(input);
  const month = data.month ? monthOf(data.month) : monthOf(today);
  if (month !== monthOf(today) && month !== previousMonth(today)) {
    throw new AppError("INVALID_INPUT", "un bilan se note pour le mois en cours ou le mois précédent");
  }
  return withTransaction(db, async (client) => {
    const summary = summarize((await loadObjectives(client, today)).cards);
    const row = (
      await client.query<ReviewRow>(
        `INSERT INTO objective_reviews (month, note, active, ahead, on_track, behind, late, achieved, reviewed_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (month) DO UPDATE SET note = EXCLUDED.note, active = EXCLUDED.active, ahead = EXCLUDED.ahead, on_track = EXCLUDED.on_track,
               behind = EXCLUDED.behind, late = EXCLUDED.late, achieved = EXCLUDED.achieved, reviewed_on = EXCLUDED.reviewed_on, updated_at = now()
         RETURNING month::text, note, active, ahead, on_track, behind, late, achieved, reviewed_on::text`,
        [month, data.note, summary.active, summary.ahead, summary.onTrack, summary.behind, summary.late, summary.achieved, today],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "objective.review_saved", actor, payload: { month } });
    return toReview(row);
  });
}

export type Pilotage = {
  /** Les objectifs en cours, par groupe de rythme ; dans un groupe, l'échéance la plus proche d'abord. */
  groups: Record<PaceGroup, ObjectiveCard[]>;
  next: Map<string, NextAction>;
  /** Les objectifs en cours sans prochaine action. */
  withoutNext: number;
  summary: Summary;
  reviews: Review[];
  /** Le mois en cours a-t-il son bilan ? Et le précédent ? */
  currentMonth: string;
  currentDone: boolean;
  previousMonth: string;
  previousDone: boolean;
};

export async function loadPilotage(db: Queryable, today: string): Promise<Pilotage> {
  const { cards } = await loadObjectives(db, today);
  const active = cards.filter((c) => c.status === "active");
  const groups: Record<PaceGroup, ObjectiveCard[]> = { watch: [], on_track: [], ahead: [], unmeasured: [] };
  for (const card of active) groups[paceGroup(card)].push(card);
  const next = await nextActions(
    db,
    active.map((c) => c.id),
  );
  const reviews = await listReviews(db);
  const current = monthOf(today);
  const previous = previousMonth(today);
  return {
    groups,
    next,
    withoutNext: active.filter((c) => !next.has(c.id)).length,
    summary: summarize(cards),
    reviews,
    currentMonth: current,
    currentDone: reviews.some((r) => r.month === current),
    previousMonth: previous,
    previousDone: reviews.some((r) => r.month === previous),
  };
}
