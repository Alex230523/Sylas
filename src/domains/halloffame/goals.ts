import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { localDate } from "../../lib/time";
import { personalContextId } from "../travel/places";
import {
  goalPace,
  goalProgress,
  LIFE_GOAL_METRICS,
  TICKET_CATEGORIES,
  type LifeGoalMetric,
  type RecapStats,
  type TicketCategory,
} from "./format";
import { yearStats } from "./recap";

/**
 * Objectifs de l'année (élément `goal` + table `life_goals`, ADR 0031) :
 * « 3 nouveaux pays », « 20 concerts », « 150 séances ». La progression se
 * CALCULE depuis les autres modules (voyages, billets, sport, trophées,
 * bucket list) ; seule la mesure « à la main » se tient par Alex.
 */
export type LifeGoal = {
  id: string;
  title: string;
  year: number;
  metric: LifeGoalMetric;
  ticketCategory: TicketCategory | null;
  target: number;
  manualValue: number;
  status: "active" | "achieved" | "abandoned";
  achievedOn: string | null;
  value: number;
  percent: number;
  pace: ReturnType<typeof goalPace>;
};

type Row = {
  item_id: string;
  title: string;
  year: number;
  metric: LifeGoalMetric;
  ticket_category: TicketCategory | null;
  target: string;
  manual_value: string;
  status: LifeGoal["status"];
  achieved_on: string | null;
};

const SELECT = `SELECT g.item_id, i.title, g.year, g.metric, g.ticket_category, g.target::text, g.manual_value::text, g.status, g.achieved_on::text
                  FROM life_goals g JOIN items i ON i.id = g.item_id`;

/** Valeur d'une mesure à partir des chiffres de l'année. */
export function metricValue(
  metric: LifeGoalMetric,
  stats: RecapStats,
  options: { ticketCategory: TicketCategory | null; manualValue: number },
): number {
  switch (metric) {
    case "countries":
      return stats.countries.length;
    case "new_countries":
      return stats.newCountries.length;
    case "trips":
      return stats.trips;
    case "tickets":
      return options.ticketCategory
        ? (stats.tickets[options.ticketCategory] ?? 0)
        : Object.values(stats.tickets).reduce((sum, n) => sum + (n ?? 0), 0);
    case "sport_sessions":
      return stats.sportSessions;
    case "sport_km":
      return stats.sportKm;
    case "trophies":
      return stats.trophies;
    case "bucket":
      return stats.bucketDone;
    case "books":
      return stats.booksRead;
    case "films":
      return stats.filmsWatched;
    case "manual":
      return options.manualValue;
  }
}

function toGoal(r: Row, stats: RecapStats, today: string): LifeGoal {
  const target = Number(r.target);
  const manualValue = Number(r.manual_value);
  const value = metricValue(r.metric, stats, { ticketCategory: r.ticket_category, manualValue });
  const { percent } = goalProgress(value, target);
  return {
    id: r.item_id,
    title: r.title,
    year: r.year,
    metric: r.metric,
    ticketCategory: r.ticket_category,
    target,
    manualValue,
    status: r.status,
    achievedOn: r.achieved_on,
    value,
    percent: r.status === "achieved" ? 100 : percent,
    pace: r.status === "achieved" ? "done" : goalPace(percent, r.year, today),
  };
}

/** Objectifs d'une année (toutes par défaut), avec leur progression calculée. */
export async function listLifeGoals(db: Queryable, options: { year?: number } = {}, today = localDate()): Promise<LifeGoal[]> {
  const rows = (
    await db.query<Row>(
      `${SELECT} WHERE i.archived_at IS NULL AND ($1::int IS NULL OR g.year = $1)
        ORDER BY g.year DESC, CASE g.status WHEN 'active' THEN 0 WHEN 'achieved' THEN 1 ELSE 2 END, i.created_at`,
      [options.year ?? null],
    )
  ).rows;
  const statsByYear = new Map<number, RecapStats>();
  const goals: LifeGoal[] = [];
  for (const row of rows) {
    let stats = statsByYear.get(row.year);
    if (!stats) {
      stats = await yearStats(db, row.year, today);
      statsByYear.set(row.year, stats);
    }
    goals.push(toGoal(row, stats, today));
  }
  return goals;
}

export const lifeGoalInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    year: z.number().int().min(2000).max(2100),
    metric: z.enum(LIFE_GOAL_METRICS),
    ticketCategory: z.enum(TICKET_CATEGORIES).nullish(),
    target: z.number().positive().max(1_000_000),
  })
  .refine((g) => g.metric === "tickets" || !g.ticketCategory, {
    message: "une catégorie de billet va avec la mesure « billets »",
    path: ["ticketCategory"],
  });

export async function createLifeGoal(db: Queryable, input: z.input<typeof lifeGoalInputSchema>, actor: Actor): Promise<string> {
  const data = lifeGoalInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "goal",
        title: data.title,
        contextId: await personalContextId(client),
        metadata: { module: "hall-of-fame" },
        occurredAt: new Date(`${data.year}-12-31T12:00:00Z`),
      },
      actor,
    );
    await client.query(`INSERT INTO life_goals (item_id, year, metric, ticket_category, target) VALUES ($1, $2, $3, $4, $5)`, [
      item.id,
      data.year,
      data.metric,
      data.ticketCategory ?? null,
      Math.round(data.target * 10) / 10,
    ]);
    return item.id;
  });
}

export const lifeGoalPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    target: z.number().positive().max(1_000_000).optional(),
    manualValue: z.number().min(0).max(1_000_000).optional(),
    status: z.enum(["active", "abandoned"]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export async function updateLifeGoal(db: Queryable, id: string, patch: z.input<typeof lifeGoalPatchSchema>, actor: Actor): Promise<void> {
  const data = lifeGoalPatchSchema.parse(patch);
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  await withTransaction(db, async (client) => {
    const current = (
      await client.query<{ target: string; manual_value: string; status: LifeGoal["status"] }>(
        `SELECT g.target::text, g.manual_value::text, g.status FROM life_goals g JOIN items i ON i.id = g.item_id
          WHERE g.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF g`,
        [id],
      )
    ).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "objectif introuvable");
    if (data.status && current.status === "achieved") throw new AppError("CONFLICT", "cet objectif est déjà atteint");
    const fields = data.title ? await updateItem(client, id, { title: data.title }, actor, { emit: false }) : [];
    const next = {
      target: data.target === undefined ? Number(current.target) : Math.round(data.target * 10) / 10,
      manualValue: data.manualValue === undefined ? Number(current.manual_value) : Math.round(data.manualValue * 10) / 10,
      status: data.status ?? current.status,
    };
    if (next.target !== Number(current.target)) fields.push("target");
    if (next.manualValue !== Number(current.manual_value)) fields.push("manualValue");
    if (next.status !== current.status) fields.push("status");
    if (!fields.length) return;
    await client.query(`UPDATE life_goals SET target = $2, manual_value = $3, status = $4 WHERE item_id = $1`, [
      id,
      next.target,
      next.manualValue,
      next.status,
    ]);
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
  });
}

export async function removeLifeGoal(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  const exists = (await db.query(`SELECT 1 FROM life_goals WHERE item_id = $1`, [id])).rowCount;
  if (!exists) throw new AppError("NOT_FOUND", "objectif introuvable");
  await archiveItem(db, id, actor);
}

/**
 * Objectifs atteints depuis la dernière fois : marqués une seule fois, le
 * jour où la mesure dépasse la cible (`hof.goal_achieved` : la règle des
 * trophées en fait un trophée). Une année passée se rattrape (photos lues
 * tard, billet ajouté après coup) : l'objectif est alors daté du 31 décembre.
 */
export async function evaluateLifeGoals(db: Queryable, actor: Actor, today = localDate()): Promise<{ id: string; title: string }[]> {
  return withTransaction(db, async (client) => {
    const year = Number(today.slice(0, 4));
    const active = (await listLifeGoals(client, {}, today)).filter((g) => g.status === "active" && g.year <= year && g.value >= g.target);
    const achieved: { id: string; title: string }[] = [];
    for (const goal of active) {
      const on = goal.year < year ? `${goal.year}-12-31` : today;
      const updated = await client.query(
        `UPDATE life_goals SET status = 'achieved', achieved_on = $2 WHERE item_id = $1 AND status = 'active'`,
        [goal.id, on],
      );
      if (!updated.rowCount) continue;
      await emitEvent(client, { type: "hof.goal_achieved", actor, itemId: goal.id, payload: { metric: goal.metric } });
      achieved.push({ id: goal.id, title: goal.title });
    }
    return achieved;
  });
}
