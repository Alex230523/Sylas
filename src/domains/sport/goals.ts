import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { daysBetween, isLocalDate, localDate } from "../../lib/time";
import { SPORT_IDS, type Sport } from "./format";
import {
  earnedMedals,
  medalLabel,
  raceResult,
  recordsBeaten,
  sportTotals,
  volumeProgress,
  type GoalMetric,
  type RecordKind,
  type VolumeProgress,
  type WorkoutFact,
} from "./progress";
import { setRecordFlags, workoutFacts } from "./workouts";

/**
 * Objectifs (élément `goal`, que le Hall of Fame du lot 6 reprendra),
 * médailles et records. Les progrès se CALCULENT depuis les séances faites :
 * rien n'est compté à la main, et retirer une séance corrige tout.
 */
export type SportGoal = {
  id: string;
  title: string;
  kind: "volume" | "race";
  sport: Sport | null;
  metric: GoalMetric | null;
  target: number | null;
  startsOn: string | null;
  endsOn: string | null;
  raceOn: string | null;
  raceDistanceM: number | null;
  raceTargetSeconds: number | null;
  status: "active" | "achieved" | "abandoned";
  achievedAt: Date | null;
  resultItemId: string | null;
  /** Volume : progression calculée. */
  progress: VolumeProgress | null;
  /** Course : jours avant (négatif : passée) et séance qui en tient lieu. */
  daysLeft: number | null;
  result: WorkoutFact | null;
};

const date = z.string().refine(isLocalDate, "date invalide");
const title = z.string().trim().min(1).max(120);

export const goalInputSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("volume"),
      title,
      sport: z.enum(SPORT_IDS).nullable().default(null),
      metric: z.enum(["sessions", "distance", "duration"]),
      target: z.number().positive().max(1_000_000),
      startsOn: date,
      endsOn: date,
    })
    .refine((g) => g.endsOn >= g.startsOn, { message: "la fin doit suivre le début", path: ["endsOn"] }),
  z.object({
    kind: z.literal("race"),
    title,
    sport: z.enum(SPORT_IDS).nullable().default(null),
    raceOn: date,
    distanceKm: z.number().min(0.1).max(1000),
    targetMinutes: z.number().int().min(1).max(10_080).nullish(),
  }),
]);

type GoalRow = {
  item_id: string;
  title: string;
  kind: "volume" | "race";
  sport: Sport | null;
  metric: GoalMetric | null;
  target: string | null;
  starts_on: string | null;
  ends_on: string | null;
  race_on: string | null;
  race_distance_m: number | null;
  race_target_seconds: number | null;
  status: SportGoal["status"];
  achieved_at: Date | null;
  result_item_id: string | null;
};

const SELECT = `SELECT g.item_id, i.title, g.kind, g.sport, g.metric, g.target, g.starts_on::text, g.ends_on::text, g.race_on::text,
                       g.race_distance_m, g.race_target_seconds, g.status, g.achieved_at, g.result_item_id
                  FROM sport_goals g JOIN items i ON i.id = g.item_id`;

function toGoal(r: GoalRow, facts: readonly WorkoutFact[], today: string): SportGoal {
  const progress =
    r.kind === "volume"
      ? volumeProgress(
          { sport: r.sport, metric: r.metric!, target: Number(r.target), startsOn: r.starts_on!, endsOn: r.ends_on! },
          facts,
          today,
        )
      : null;
  const result =
    r.kind === "race"
      ? raceResult({ sport: r.sport, raceOn: r.race_on!, distanceM: r.race_distance_m!, targetSeconds: r.race_target_seconds }, facts)
      : null;
  return {
    id: r.item_id,
    title: r.title,
    kind: r.kind,
    sport: r.sport,
    metric: r.metric,
    target: r.target === null ? null : Number(r.target),
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    raceOn: r.race_on,
    raceDistanceM: r.race_distance_m,
    raceTargetSeconds: r.race_target_seconds,
    status: r.status,
    achievedAt: r.achieved_at,
    resultItemId: r.result_item_id,
    progress,
    daysLeft: r.race_on ? daysBetween(today, r.race_on) : null,
    result,
  };
}

/** Objectifs non retirés : en cours d'abord, puis atteints, puis abandonnés. */
export async function listGoals(db: Queryable, today = localDate(), facts?: readonly WorkoutFact[]): Promise<SportGoal[]> {
  // L'une après l'autre : `db` peut être le client d'une transaction.
  const rows = await db.query<GoalRow>(
    `${SELECT} WHERE i.archived_at IS NULL
      ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'achieved' THEN 1 ELSE 2 END, coalesce(g.race_on, g.ends_on), i.created_at`,
  );
  const all = facts ?? (await workoutFacts(db));
  return rows.rows.map((r) => toGoal(r, all, today));
}

export async function createGoal(db: Queryable, input: z.input<typeof goalInputSchema>, actor: Actor): Promise<string> {
  const data = goalInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const context = (await client.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id;
    const item = await createItem(
      client,
      {
        kind: "goal",
        title: data.title,
        contextId: context ?? null,
        metadata: { module: "sport" },
        occurredAt: data.kind === "race" ? new Date(`${data.raceOn}T12:00:00Z`) : null,
      },
      actor,
    );
    if (data.kind === "volume") {
      await client.query(
        `INSERT INTO sport_goals (item_id, kind, sport, metric, target, starts_on, ends_on) VALUES ($1, 'volume', $2, $3, $4, $5, $6)`,
        [item.id, data.sport, data.metric, data.target, data.startsOn, data.endsOn],
      );
    } else {
      await client.query(
        `INSERT INTO sport_goals (item_id, kind, sport, race_on, race_distance_m, race_target_seconds) VALUES ($1, 'race', $2, $3, $4, $5)`,
        [item.id, data.sport, data.raceOn, Math.round(data.distanceKm * 1000), data.targetMinutes ? data.targetMinutes * 60 : null],
      );
    }
    return item.id;
  });
}

/** Abandonner un objectif, ou le reprendre. */
export async function setGoalStatus(db: Queryable, id: string, status: "active" | "abandoned", actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE sport_goals SET status = $2, achieved_at = NULL WHERE item_id = $1 AND status <> 'achieved'
         AND EXISTS (SELECT 1 FROM items WHERE id = $1 AND archived_at IS NULL)`,
      [id, status],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "objectif introuvable ou déjà atteint");
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: ["status"] } });
  });
}

export async function renameGoal(db: Queryable, id: string, newTitle: string, actor: Actor): Promise<void> {
  await updateItem(db, id, { title: title.parse(newTitle) }, actor);
}

export async function removeGoal(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  const exists = (await db.query(`SELECT 1 FROM sport_goals WHERE item_id = $1`, [id])).rowCount;
  if (!exists) throw new AppError("NOT_FOUND", "objectif introuvable");
  await archiveItem(db, id, actor);
}

/**
 * Objectifs atteints depuis la dernière fois (règle « Séance enregistrée
 * seule ») : volume atteint, ou course courue. Marqués une seule fois.
 */
export async function evaluateGoals(
  db: Queryable,
  actor: Actor,
  today = localDate(),
): Promise<{ id: string; title: string; kind: "volume" | "race" }[]> {
  return withTransaction(db, async (client) => {
    const facts = await workoutFacts(client);
    const goals = (await listGoals(client, today, facts)).filter((g) => g.status === "active");
    const achieved: { id: string; title: string; kind: "volume" | "race" }[] = [];
    for (const goal of goals) {
      const done = goal.kind === "volume" ? goal.progress?.state === "achieved" : goal.result !== null;
      if (!done) continue;
      const updated = await client.query(
        `UPDATE sport_goals SET status = 'achieved', achieved_at = now(), result_item_id = $2 WHERE item_id = $1 AND status = 'active'`,
        [goal.id, goal.result?.itemId ?? null],
      );
      if (!updated.rowCount) continue;
      await emitEvent(client, { type: "sport.goal_achieved", actor, itemId: goal.id, payload: { kind: goal.kind } });
      achieved.push({ id: goal.id, title: goal.title, kind: goal.kind });
    }
    return achieved;
  });
}

// ── Médailles ──────────────────────────────────────────────────────────

export type EarnedMedal = { code: string; label: string; earnedAt: Date; itemId: string | null };

export async function listMedals(db: Queryable): Promise<EarnedMedal[]> {
  return (
    await db.query<{ code: string; earned_at: Date; item_id: string | null }>(
      `SELECT code, earned_at, item_id FROM sport_medals ORDER BY earned_at DESC, code`,
    )
  ).rows.map((r) => ({ code: r.code, label: medalLabel(r.code), earnedAt: r.earned_at, itemId: r.item_id }));
}

/** Nouvelles médailles méritées par les séances faites ; chacune n'est gagnée qu'une fois. */
export async function awardMedals(db: Queryable, actor: Actor, itemId: string | null, facts?: readonly WorkoutFact[]): Promise<string[]> {
  return withTransaction(db, async (client) => {
    const all = facts ?? (await workoutFacts(client));
    const fresh: string[] = [];
    for (const medal of earnedMedals(sportTotals(all))) {
      const inserted = await client.query(`INSERT INTO sport_medals (code, item_id) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`, [
        medal.code,
        itemId,
      ]);
      if (!inserted.rowCount) continue;
      await emitEvent(client, { type: "sport.medal_earned", actor, itemId, payload: { code: medal.code } });
      fresh.push(medal.code);
    }
    return fresh;
  });
}

// ── Records ────────────────────────────────────────────────────────────

/**
 * Records qu'une séance bat face à TOUTES les autres séances faites (un
 * import d'anciennes séances ne fait donc pas de faux record) ; notés sur la
 * séance et dans le journal.
 */
export async function noteRecords(db: Queryable, itemId: string, actor: Actor, facts?: readonly WorkoutFact[]): Promise<RecordKind[]> {
  return withTransaction(db, async (client) => {
    const all = facts ?? (await workoutFacts(client));
    const mine = all.find((f) => f.itemId === itemId);
    if (!mine) return [];
    const kinds = recordsBeaten(mine, all);
    if (!kinds.length) return [];
    await setRecordFlags(client, itemId, kinds);
    await emitEvent(client, { type: "sport.record_set", actor, itemId, payload: { kinds } });
    return kinds;
  });
}
