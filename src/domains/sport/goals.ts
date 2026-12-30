import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { daysBetween, isLocalDate, localDate } from "../../lib/time";
import { patchOf } from "../../lib/patch";
import { SPORT_IDS, type Sport } from "./format";
import {
  countdown,
  earnedMedals,
  formatRaceTime,
  goalState,
  longestSince,
  stepStates,
  type GoalState,
  type GoalStep,
  type StepState,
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
  /** Plan unique 43 : l'épreuve (« 20 km de Bruxelles »), le compte à rebours, l'état. */
  eventName: string | null;
  countdown: { days: number; label: string } | null;
  state: GoalState;
  /** Étapes de la préparation, et la plus longue séance depuis le début de l'objectif. */
  steps: StepState[];
  longest: WorkoutFact | null;
  /** Résultat confirmé par Alex (temps officiel), et l'option Hall of Fame (non par défaut). */
  resultConfirmedAt: Date | null;
  resultSeconds: number | null;
  hallOfFame: boolean;
  /** Alex a répondu « Plus tard » à la proposition d'inscrire cet objectif au Hall of Fame. */
  hallDeclined: boolean;
  /** Le trophée qui inscrit ce résultat au Hall of Fame, s'il existe. */
  trophyId: string | null;
  createdOn: string;
};

const date = z.string().refine(isLocalDate, "date invalide");
const title = z.string().trim().min(1).max(120);

/** Une étape de préparation : un libellé, un jour facultatif, une distance facultative (atteinte seule par une séance). */
export const goalStepInputSchema = z.object({
  label: z.string().trim().min(1).max(120),
  dueOn: date.nullish(),
  distanceKm: z.number().min(0.1).max(1000).nullish(),
});

const eventName = z
  .string()
  .trim()
  .max(120)
  .nullish()
  .transform((v) => v || null);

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
      hallOfFame: z.boolean().default(false),
    })
    .refine((g) => g.endsOn >= g.startsOn, { message: "la fin doit suivre le début", path: ["endsOn"] }),
  z.object({
    kind: z.literal("race"),
    title,
    sport: z.enum(SPORT_IDS).nullable().default(null),
    raceOn: date,
    distanceKm: z.number().min(0.1).max(1000),
    targetMinutes: z.number().int().min(1).max(10_080).nullish(),
    /** Cible à la seconde (une allure par km ne tombe pas sur une minute ronde) ; l'emporte sur `targetMinutes`. */
    targetSeconds: z.number().int().min(60).max(604_800).nullish(),
    eventName,
    steps: z.array(goalStepInputSchema).max(20).default([]),
    hallOfFame: z.boolean().default(false),
  }),
]);

/** Ce qu'Alex modifie sur un objectif ; un champ absent ne change pas. */
export const goalPatchSchema = patchOf(
  z.object({
    title,
    eventName,
    raceOn: date,
    distanceKm: z.number().min(0.1).max(1000),
    targetMinutes: z.number().int().min(1).max(10_080).nullable(),
    targetSeconds: z.number().int().min(60).max(604_800).nullable(),
    steps: z.array(goalStepInputSchema).max(20),
    hallOfFame: z.boolean(),
    /** « Plus tard » à la proposition du Hall of Fame (vrai), ou la reposer (faux). */
    hallDeclined: z.boolean(),
  }),
);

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
  event_name: string | null;
  hall_of_fame: boolean;
  hall_declined_at: Date | null;
  result_confirmed_at: Date | null;
  result_seconds: number | null;
  created_on: string;
  trophy_id: string | null;
};

const SELECT = `SELECT g.item_id, i.title, g.kind, g.sport, g.metric, g.target, g.starts_on::text, g.ends_on::text, g.race_on::text,
                       g.race_distance_m, g.race_target_seconds, g.status, g.achieved_at, g.result_item_id,
                       g.event_name, g.hall_of_fame, g.hall_declined_at, g.result_confirmed_at, g.result_seconds,
                       (i.created_at AT TIME ZONE 'Europe/Brussels')::date::text AS created_on,
                       (SELECT t.item_id FROM trophies t JOIN items ti ON ti.id = t.item_id
                         WHERE t.code = 'objectif-sport-' || g.item_id AND ti.archived_at IS NULL) AS trophy_id
                  FROM sport_goals g JOIN items i ON i.id = g.item_id`;

function toGoal(r: GoalRow, facts: readonly WorkoutFact[], today: string, steps: readonly GoalStep[]): SportGoal {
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
    eventName: r.event_name,
    countdown: r.race_on ? countdown(today, r.race_on) : r.ends_on ? countdown(today, r.ends_on) : null,
    state: goalState({
      kind: r.kind,
      status: r.status,
      raceOn: r.race_on,
      endsOn: r.ends_on,
      confirmed: r.result_confirmed_at !== null,
      today,
    }),
    steps: stepStates(steps, facts, { sport: r.sport, since: r.created_on, today }),
    longest: r.kind === "race" ? longestSince(facts, r.sport, r.created_on, today) : null,
    resultConfirmedAt: r.result_confirmed_at,
    resultSeconds: r.result_seconds,
    hallOfFame: r.hall_of_fame,
    hallDeclined: r.hall_declined_at !== null,
    trophyId: r.trophy_id,
    createdOn: r.created_on,
  };
}

async function stepsOf(db: Queryable, goalIds: readonly string[]): Promise<Map<string, GoalStep[]>> {
  const map = new Map<string, GoalStep[]>();
  if (!goalIds.length) return map;
  const rows = (
    await db.query<{
      goal_id: string;
      id: string;
      label: string;
      due_on: string | null;
      distance_m: number | null;
      done_on: string | null;
    }>(
      `SELECT goal_id, id, label, due_on::text, distance_m, done_on::text FROM sport_goal_steps WHERE goal_id = ANY($1::uuid[]) ORDER BY goal_id, position`,
      [goalIds],
    )
  ).rows;
  for (const r of rows) {
    map.set(r.goal_id, [
      ...(map.get(r.goal_id) ?? []),
      { id: r.id, label: r.label, dueOn: r.due_on, distanceM: r.distance_m, doneOn: r.done_on },
    ]);
  }
  return map;
}

/** Objectifs non retirés : en cours d'abord, puis atteints, puis abandonnés. */
export async function listGoals(db: Queryable, today = localDate(), facts?: readonly WorkoutFact[]): Promise<SportGoal[]> {
  // L'une après l'autre : `db` peut être le client d'une transaction.
  const rows = await db.query<GoalRow>(
    `${SELECT} WHERE i.archived_at IS NULL
      ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'achieved' THEN 1 ELSE 2 END, coalesce(g.race_on, g.ends_on), i.created_at`,
  );
  const all = facts ?? (await workoutFacts(db));
  const steps = await stepsOf(
    db,
    rows.rows.map((r) => r.item_id),
  );
  return rows.rows.map((r) => toGoal(r, all, today, steps.get(r.item_id) ?? []));
}

/** Un objectif (lien direct : `/sport/objectifs/[id]`), retiré exclu. */
export async function getGoal(db: Queryable, id: string, today = localDate()): Promise<SportGoal | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<GoalRow>(`${SELECT} WHERE g.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  if (!row) return null;
  const steps = await stepsOf(db, [id]);
  return toGoal(row, await workoutFacts(db), today, steps.get(id) ?? []);
}

async function writeSteps(db: Queryable, goalId: string, steps: readonly z.infer<typeof goalStepInputSchema>[]): Promise<void> {
  await db.query(`DELETE FROM sport_goal_steps WHERE goal_id = $1`, [goalId]);
  for (const [i, step] of steps.entries()) {
    await db.query(`INSERT INTO sport_goal_steps (goal_id, position, label, due_on, distance_m) VALUES ($1, $2, $3, $4, $5)`, [
      goalId,
      i + 1,
      step.label,
      step.dueOn ?? null,
      step.distanceKm ? Math.round(step.distanceKm * 1000) : null,
    ]);
  }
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
        `INSERT INTO sport_goals (item_id, kind, sport, metric, target, starts_on, ends_on, hall_of_fame) VALUES ($1, 'volume', $2, $3, $4, $5, $6, $7)`,
        [item.id, data.sport, data.metric, data.target, data.startsOn, data.endsOn, data.hallOfFame],
      );
    } else {
      await client.query(
        `INSERT INTO sport_goals (item_id, kind, sport, race_on, race_distance_m, race_target_seconds, event_name, hall_of_fame)
         VALUES ($1, 'race', $2, $3, $4, $5, $6, $7)`,
        [
          item.id,
          data.sport,
          data.raceOn,
          Math.round(data.distanceKm * 1000),
          data.targetSeconds ?? (data.targetMinutes ? data.targetMinutes * 60 : null),
          data.eventName,
          data.hallOfFame,
        ],
      );
      await writeSteps(client, item.id, data.steps);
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

export async function removeGoal(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  const exists = (await db.query(`SELECT 1 FROM sport_goals WHERE item_id = $1`, [id])).rowCount;
  if (!exists) throw new AppError("NOT_FOUND", "objectif introuvable");
  await archiveItem(db, id, actor);
}

// ── Plan unique 43 : modifier, étapes, résultat confirmé ────────────────

type GoalLock = { kind: "volume" | "race"; status: SportGoal["status"]; race_on: string | null; confirmed: boolean };

async function lockGoal(client: Queryable, id: string): Promise<GoalLock> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  const row = (
    await client.query<GoalLock>(
      `SELECT g.kind, g.status, g.race_on::text, g.result_confirmed_at IS NOT NULL AS confirmed
         FROM sport_goals g JOIN items i ON i.id = g.item_id
        WHERE g.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF g`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "objectif introuvable");
  return row;
}

/**
 * Modifier un objectif. Changer le jour ou la distance d'une course déjà
 * courue la remet « en cours » : le résultat trouvé ne correspondait qu'à
 * l'ancienne épreuve. Un résultat CONFIRMÉ, lui, ne bouge plus.
 * Cocher l'option Hall of Fame n'inscrit rien ici : c'est l'action qui le fait,
 * pour qu'une seule fonction décide (`goalTrophyAward`).
 */
export async function updateGoal(db: Queryable, id: string, input: z.input<typeof goalPatchSchema>, actor: Actor): Promise<void> {
  const patch = goalPatchSchema.parse(input);
  await withTransaction(db, async (client) => {
    const goal = await lockGoal(client, id);
    const raceFields = (["eventName", "raceOn", "distanceKm", "targetMinutes", "targetSeconds", "steps"] as const).filter(
      (k) => patch[k] !== undefined,
    );
    if (goal.kind === "volume" && raceFields.length) {
      throw new AppError("INVALID_INPUT", "épreuve, jour, distance et étapes ne concernent qu'une course");
    }
    const moves = patch.raceOn !== undefined || patch.distanceKm !== undefined;
    if (goal.confirmed && moves) {
      throw new AppError("CONFLICT", "le résultat est déjà confirmé : le jour et la distance ne changent plus");
    }
    if (patch.title !== undefined) await updateItem(client, id, { title: patch.title }, actor);
    const sets: string[] = [];
    const params: unknown[] = [id];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (patch.eventName !== undefined) set("event_name", patch.eventName);
    if (patch.raceOn !== undefined) set("race_on", patch.raceOn);
    if (patch.distanceKm !== undefined) set("race_distance_m", Math.round(patch.distanceKm * 1000));
    if (patch.targetMinutes !== undefined) set("race_target_seconds", patch.targetMinutes ? patch.targetMinutes * 60 : null);
    if (patch.targetSeconds !== undefined) set("race_target_seconds", patch.targetSeconds);
    if (patch.hallOfFame !== undefined) set("hall_of_fame", patch.hallOfFame);
    if (patch.hallDeclined !== undefined) set("hall_declined_at", patch.hallDeclined ? new Date() : null);
    if (moves && goal.status === "achieved") {
      sets.push(`status = 'active'`, `achieved_at = NULL`, `result_item_id = NULL`);
    }
    if (sets.length) await client.query(`UPDATE sport_goals SET ${sets.join(", ")} WHERE item_id = $1`, params);
    if (patch.steps !== undefined) await replaceSteps(client, id, patch.steps);
    const fields = Object.keys(patch).filter((k) => k !== "title");
    if (fields.length) await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
  });
}

/** Remplace les étapes en gardant celles déjà cochées à la main (même libellé). */
async function replaceSteps(client: Queryable, goalId: string, steps: readonly z.infer<typeof goalStepInputSchema>[]): Promise<void> {
  const done = new Map(
    (
      await client.query<{ label: string; done_on: string }>(
        `SELECT label, done_on::text FROM sport_goal_steps WHERE goal_id = $1 AND done_on IS NOT NULL`,
        [goalId],
      )
    ).rows.map((r) => [r.label.toLocaleLowerCase("fr"), r.done_on] as const),
  );
  await writeSteps(client, goalId, steps);
  for (const [label, doneOn] of done) {
    await client.query(`UPDATE sport_goal_steps SET done_on = $3 WHERE goal_id = $1 AND lower(label) = $2`, [goalId, label, doneOn]);
  }
}

/** Cocher (ou décocher) une étape à la main : une sortie faite hors de SYLAS, un dossard retiré. */
export async function setGoalStep(
  db: Queryable,
  goalId: string,
  stepId: string,
  done: boolean,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  if (!z.uuid().safeParse(stepId).success) throw new AppError("NOT_FOUND", "étape introuvable");
  await withTransaction(db, async (client) => {
    await lockGoal(client, goalId);
    const result = await client.query(`UPDATE sport_goal_steps SET done_on = $3 WHERE goal_id = $1 AND id = $2`, [
      goalId,
      stepId,
      done ? today : null,
    ]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "étape introuvable");
    await emitEvent(client, { type: "item.updated", actor, itemId: goalId, payload: { fields: ["steps"] } });
  });
}

export const confirmResultSchema = z.object({
  /** Temps officiel, en secondes ; absent : celui de la séance trouvée. */
  seconds: z.number().int().min(1).max(604_800).nullish(),
});

/**
 * Confirmer le résultat d'une course : le temps officiel (la puce, pas la
 * montre), ou celui de la séance trouvée. Possible le jour même ou après,
 * même sans séance (course faite sans montre). Une seule confirmation :
 * répéter le même temps ne change rien ; le corriger reste possible tant que
 * rien n'est inscrit au Hall of Fame, dont le trophée garde son texte.
 */
export async function confirmGoalResult(
  db: Queryable,
  id: string,
  input: z.input<typeof confirmResultSchema>,
  actor: Actor,
  today = localDate(),
): Promise<{ changed: boolean }> {
  const { seconds } = confirmResultSchema.parse(input);
  return withTransaction(db, async (client) => {
    const locked = await lockGoal(client, id);
    if (locked.kind !== "race") throw new AppError("INVALID_INPUT", "seul le résultat d'une course se confirme");
    if (locked.status === "abandoned") throw new AppError("CONFLICT", "objectif abandonné : reprends-le d'abord");
    if (!locked.race_on || locked.race_on > today) throw new AppError("CONFLICT", "la course n'a pas encore eu lieu");
    const goal = (await getGoal(client, id, today))!;
    const time = seconds ?? goal.result?.durationSeconds ?? null;
    if (!time) throw new AppError("INVALID_INPUT", "indique ton temps officiel");
    if (goal.resultConfirmedAt) {
      if (goal.resultSeconds === time) return { changed: false };
      if (goal.trophyId) throw new AppError("CONFLICT", "résultat déjà inscrit au Hall of Fame : corrige le trophée là-bas");
    }
    await client.query(
      `UPDATE sport_goals SET result_confirmed_at = now(), result_seconds = $2, status = 'achieved',
              achieved_at = COALESCE(achieved_at, now()), result_item_id = COALESCE(result_item_id, $3)
        WHERE item_id = $1`,
      [id, time, goal.result?.itemId ?? null],
    );
    await emitEvent(client, { type: "sport.goal_confirmed", actor, itemId: id, payload: {} });
    return { changed: true };
  });
}

/**
 * Objectif réussi : SYLAS propose de l'inscrire au Hall of Fame (30/12/2026). Seulement quand l'inscription
 * aurait lieu si l'option était cochée, qu'elle ne l'est pas, qu'aucun trophée n'existe et qu'Alex n'a pas dit
 * « Plus tard ». Une course courue au-dessus du temps visé n'est pas « réussie » : pas de proposition (l'option
 * de la fiche reste là). Pur.
 */
export function hallProposal(goal: SportGoal): { title: string; detail: string } | null {
  if (goal.hallOfFame || goal.hallDeclined || goal.trophyId || goal.status !== "achieved") return null;
  if (!goalTrophyAward({ ...goal, hallOfFame: true })) return null;
  if (goal.kind === "volume") return { title: goal.title, detail: "objectif atteint" };
  const name = goal.eventName ?? goal.title;
  if (!goal.resultSeconds) return { title: name, detail: "course courue" };
  const time = formatRaceTime(goal.resultSeconds);
  if (!goal.raceTargetSeconds) return { title: name, detail: `en ${time}` };
  const under = goal.raceTargetSeconds - goal.resultSeconds;
  if (under < 0) return null;
  return {
    title: name,
    detail:
      under === 0 ? `en ${time}, pile ton objectif` : `en ${time}, ${under < 60 ? `${under} s` : formatRaceTime(under)} sous ton objectif`,
  };
}

/**
 * Le trophée qu'un objectif mérite, ou null. LA règle du Hall of Fame pour le
 * sport : l'option est cochée (non par défaut), et le résultat est acquis —
 * volume atteint, ou course au temps confirmé. Le code est celui de toujours
 * (`objectif-sport-<id>`) : une seule inscription par objectif, quel que soit
 * le chemin (confirmation, règle « Trophées automatiques », rattrapage).
 */
export function goalTrophyAward(goal: SportGoal): {
  code: string;
  category: "sport";
  title: string;
  earnedOn: string;
  description: string | null;
  sourceItemId: string;
} | null {
  if (!goal.hallOfFame || goal.status !== "achieved") return null;
  if (goal.kind === "race") {
    if (!goal.resultConfirmedAt || !goal.raceOn) return null;
    const time = goal.resultSeconds ? ` en ${formatRaceTime(goal.resultSeconds)}` : "";
    return {
      code: `objectif-sport-${goal.id}`,
      category: "sport",
      title: `${goal.eventName ?? goal.title}${time}`.slice(0, 200),
      earnedOn: goal.raceOn,
      description: goal.eventName && goal.eventName !== goal.title ? goal.title : null,
      sourceItemId: goal.id,
    };
  }
  if (!goal.achievedAt) return null;
  return {
    code: `objectif-sport-${goal.id}`,
    category: "sport",
    title: `Objectif atteint : ${goal.title}`,
    earnedOn: localDate(goal.achievedAt),
    description: null,
    sourceItemId: goal.id,
  };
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
