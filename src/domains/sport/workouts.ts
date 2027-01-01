import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { addDays, isLocalDate, isLocalTime, localDate, startOfLocalDay, TIME_ZONE, zonedTimeToInstant } from "../../lib/time";
import { isGymSport, SPORT_IDS, workoutTitle, type Sport } from "./format";
import { CHECKIN_MIN_GAP_SECONDS, estimateVisit, type VisitEstimate } from "./checkins";
import type { HealthWorkout } from "./health-export";
import { getSportSettings, listRoutines, routineSnapshot, type Routine, type RoutineSnapshot } from "./plan";
import type { RunSnapshot } from "./run-templates";
import type { WorkoutFact } from "./progress";
import { nextRoutine, todayPlan, type TodayPlan } from "./rotation";

/**
 * Séances (élément `workout`, ADR 0028) : le journal de toutes les séances.
 *
 * Trois entrées :
 * - Apple Santé (Health Auto Export) : une séance par identifiant Apple ; un
 *   renvoi met à jour les mesures sans toucher à ce qu'Alex a changé (sport,
 *   séance de la rotation, notes) ;
 * - l'arrivée à la Basic-Fit (Raccourci « en arrivant ») : une séance « à
 *   confirmer », qu'une séance d'Apple Santé faite en salle confirme seule
 *   (fusion), ou qu'Alex confirme ou écarte d'un geste ;
 * - une saisie dans SYLAS.
 *
 * Données sportives, pas médicales : en clair et cherchables. La rotation
 * avance sur les séances FAITES qui portent une séance de la rotation.
 */
/** Plan unique 42 : « planned », une séance prévue dans l'agenda, qui ne compte nulle part tant qu'elle n'est pas faite. */
export type WorkoutStatus = "done" | "pending" | "dismissed" | "planned";
export type WorkoutSource = "apple_health" | "basic_fit" | "manual" | "strava_archive" | "file";

export type Workout = {
  id: string;
  title: string;
  contextId: string | null;
  sport: Sport;
  activityName: string;
  source: WorkoutSource;
  status: WorkoutStatus;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  distanceM: number | null;
  activeKcal: number | null;
  avgHr: number | null;
  maxHr: number | null;
  elevationGainM: number | null;
  indoor: boolean | null;
  arrivedAt: Date | null;
  place: string | null;
  routineId: string | null;
  /** Nom de la séance type au moment de la séance (instantané), sinon son nom actuel. */
  routineName: string | null;
  /** Plan unique 40 : ce qu'était la séance type quand la séance a été faite. */
  routineSnapshot: RoutineSnapshot | null;
  /** Plan unique 42 : le modèle de sortie de course, et ce qu'il était le jour de la séance. */
  runTemplateId: string | null;
  runSnapshot: RunSnapshot | null;
  /** Séances planifiées ensemble (répétition chaque semaine). */
  planSeriesId: string | null;
  light: boolean;
  equipmentId: string | null;
  equipmentName: string | null;
  feeling: number | null;
  notes: string | null;
  recordFlags: string[];
  /** Reçue d'Apple Santé (directement, ou arrivée à la salle confirmée par la montre) : ses mesures viennent de là. */
  fromAppleHealth: boolean;
};

/** Deux arrivées à moins de 3 heures : la même visite (une zone géographique se déclenche parfois deux fois). */
export const ARRIVAL_DEDUPE_HOURS = 3;
/** Une séance d'Apple Santé confirme une arrivée notée jusqu'à 4 h avant son début, ou 30 min après. */
export const MERGE_BEFORE_HOURS = 4;
export const MERGE_AFTER_MINUTES = 30;
/** Une séance de musculation d'au moins 20 min reçue sans arrivée prend la séance suivante de la rotation. */
export const AUTO_ROUTINE_MIN_SECONDS = 20 * 60;

type Row = {
  item_id: string;
  title: string;
  context_id: string | null;
  sport: Sport;
  activity_name: string;
  source: WorkoutSource;
  status: WorkoutStatus;
  started_at: Date;
  ended_at: Date | null;
  duration_seconds: number | null;
  distance_m: number | null;
  active_kcal: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  elevation_gain_m: number | null;
  indoor: boolean | null;
  arrived_at: Date | null;
  place: string | null;
  routine_id: string | null;
  routine_name: string | null;
  routine_snapshot: RoutineSnapshot | null;
  run_template_id: string | null;
  run_snapshot: RunSnapshot | null;
  plan_series_id: string | null;
  light: boolean;
  equipment_id: string | null;
  equipment_name: string | null;
  feeling: number | null;
  notes: string | null;
  record_flags: string[];
  from_apple_health: boolean;
};

const SELECT = `
  SELECT w.item_id, i.title, i.context_id, w.sport, w.activity_name, w.source, w.status, w.started_at, w.ended_at, w.duration_seconds,
         w.distance_m, w.active_kcal, w.avg_hr, w.max_hr, w.elevation_gain_m, w.indoor, w.arrived_at, w.place, w.routine_id,
         coalesce(w.routine_snapshot->>'name', r.name) AS routine_name, w.routine_snapshot, w.run_template_id, w.run_snapshot, w.plan_series_id, w.light, w.equipment_id, e.name AS equipment_name, w.feeling, w.notes, w.record_flags,
         (w.health_workout_id IS NOT NULL) AS from_apple_health
    FROM workouts w
    JOIN items i ON i.id = w.item_id
    LEFT JOIN sport_routines r ON r.id = w.routine_id
    LEFT JOIN sport_equipment e ON e.id = w.equipment_id`;

function toWorkout(r: Row): Workout {
  return {
    id: r.item_id,
    title: r.title,
    contextId: r.context_id,
    sport: r.sport,
    activityName: r.activity_name,
    source: r.source,
    status: r.status,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSeconds: r.duration_seconds,
    distanceM: r.distance_m,
    activeKcal: r.active_kcal,
    avgHr: r.avg_hr,
    maxHr: r.max_hr,
    elevationGainM: r.elevation_gain_m,
    indoor: r.indoor,
    arrivedAt: r.arrived_at,
    place: r.place,
    routineId: r.routine_id,
    routineName: r.routine_name,
    routineSnapshot: r.routine_snapshot,
    runTemplateId: r.run_template_id,
    runSnapshot: r.run_snapshot,
    planSeriesId: r.plan_series_id,
    light: r.light,
    equipmentId: r.equipment_id,
    equipmentName: r.equipment_name,
    feeling: r.feeling,
    notes: r.notes,
    recordFlags: r.record_flags,
    fromAppleHealth: r.from_apple_health,
  };
}

export async function getWorkout(db: Queryable, id: string): Promise<Workout | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE w.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toWorkout(row) : null;
}

export const workoutFilterSchema = z.object({
  from: z.string().refine(isLocalDate).optional().catch(undefined),
  to: z.string().refine(isLocalDate).optional().catch(undefined),
  sport: z.enum(SPORT_IDS).optional().catch(undefined),
  status: z.enum(["done", "pending"]).optional().catch(undefined),
});
export type WorkoutFilter = z.infer<typeof workoutFilterSchema> & { limit?: number };

/** Séances du journal (faites et à confirmer), les plus récentes d'abord. */
export async function listWorkouts(db: Queryable, filter: WorkoutFilter = {}): Promise<Workout[]> {
  const where = [`i.archived_at IS NULL`, `w.status IN ('done', 'pending')`];
  const params: unknown[] = [];
  if (filter.from) {
    params.push(startOfLocalDay(filter.from));
    where.push(`w.started_at >= $${params.length}`);
  }
  if (filter.to) {
    params.push(startOfLocalDay(addDays(filter.to, 1)));
    where.push(`w.started_at < $${params.length}`);
  }
  if (filter.sport) {
    params.push(filter.sport);
    where.push(`w.sport = $${params.length}`);
  }
  if (filter.status) {
    params.push(filter.status);
    where.push(`w.status = $${params.length}`);
  }
  params.push(Math.min(filter.limit ?? 200, 1000));
  const rows = (await db.query<Row>(`${SELECT} WHERE ${where.join(" AND ")} ORDER BY w.started_at DESC LIMIT $${params.length}`, params))
    .rows;
  return rows.map(toWorkout);
}

/** Faits des séances FAITES (progrès, records, médailles, objectifs, habitudes). */
export async function workoutFacts(db: Queryable, options: { from?: string; to?: string } = {}): Promise<WorkoutFact[]> {
  const params: unknown[] = [TIME_ZONE];
  const where = [`w.status = 'done'`, `i.archived_at IS NULL`];
  if (options.from) {
    params.push(startOfLocalDay(options.from));
    where.push(`w.started_at >= $${params.length}`);
  }
  if (options.to) {
    params.push(startOfLocalDay(addDays(options.to, 1)));
    where.push(`w.started_at < $${params.length}`);
  }
  const rows = (
    await db.query<{
      item_id: string;
      day: string;
      sport: Sport;
      duration_seconds: number | null;
      distance_m: number | null;
      elevation_gain_m: number | null;
      gym: boolean;
    }>(
      `SELECT w.item_id, (w.started_at AT TIME ZONE $1)::date::text AS day, w.sport, w.duration_seconds, w.distance_m, w.elevation_gain_m,
              (w.source = 'basic_fit' OR w.routine_id IS NOT NULL) AS gym
         FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE ${where.join(" AND ")} ORDER BY w.started_at`,
      params,
    )
  ).rows;
  return rows.map((r) => ({
    itemId: r.item_id,
    day: r.day,
    sport: r.sport,
    durationSeconds: r.duration_seconds,
    distanceM: r.distance_m,
    elevationGainM: r.elevation_gain_m,
    gym: r.gym,
  }));
}

// ── Rotation ───────────────────────────────────────────────────────────

export async function lastDoneRoutineId(db: Queryable): Promise<string | null> {
  return (
    (
      await db.query<{ routine_id: string }>(
        `SELECT w.routine_id FROM workouts w JOIN items i ON i.id = w.item_id
          WHERE w.status = 'done' AND w.routine_id IS NOT NULL AND i.archived_at IS NULL
          ORDER BY w.started_at DESC LIMIT 1`,
      )
    ).rows[0]?.routine_id ?? null
  );
}

/** Séance de la rotation faite ce jour-là (la plus récente) ; undefined s'il n'y en a pas. */
async function doneRoutineOn(db: Queryable, day: string): Promise<string | undefined> {
  return (
    await db.query<{ routine_id: string }>(
      `SELECT w.routine_id FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE w.status = 'done' AND w.routine_id IS NOT NULL AND i.archived_at IS NULL AND w.started_at >= $1 AND w.started_at < $2
        ORDER BY w.started_at DESC LIMIT 1`,
      [startOfLocalDay(day), startOfLocalDay(addDays(day, 1))],
    )
  ).rows[0]?.routine_id;
}

export type RotationState = {
  routines: Routine[];
  trainingWeekdays: number[];
  readinessEnabled: boolean;
  plan: TodayPlan<Routine>;
  /** Arrivées à la salle pas encore confirmées. */
  pending: Workout[];
};

/** Ce que le cockpit et l'écran Sport annoncent aujourd'hui. */
export async function rotationState(db: Queryable, today = localDate()): Promise<RotationState> {
  // L'une après l'autre : `db` peut être le client d'une transaction.
  const routines = await listRoutines(db);
  const settings = await getSportSettings(db);
  const lastDone = await lastDoneRoutineId(db);
  const doneToday = await doneRoutineOn(db, today);
  const pending = await listWorkouts(db, { status: "pending", limit: 10 });
  return {
    routines,
    trainingWeekdays: settings.trainingWeekdays,
    readinessEnabled: settings.readinessEnabled,
    plan: todayPlan({
      today,
      routines,
      trainingWeekdays: settings.trainingWeekdays,
      lastDoneRoutineId: lastDone,
      doneTodayRoutineId: doneToday,
    }),
    pending,
  };
}

// ── Écriture ───────────────────────────────────────────────────────────

/** Contexte des séances : Perso (s'il existe encore). */
async function sportContext(db: Queryable): Promise<string | null> {
  return (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id ?? null;
}

/** Matériel par défaut pour un sport : le vélo pour le vélo, les chaussures pour la course. */
async function defaultEquipment(db: Queryable, sport: Sport): Promise<string | null> {
  const kind = sport === "cycling" ? "bike" : sport === "running" ? "shoes" : null;
  if (!kind) return null;
  return (
    (await db.query<{ id: string }>(`SELECT id FROM sport_equipment WHERE kind = $1 AND is_default AND retired_at IS NULL`, [kind])).rows[0]
      ?.id ?? null
  );
}

export type NewWorkout = {
  sport: Sport;
  activityName: string;
  source: WorkoutSource;
  status: WorkoutStatus;
  healthWorkoutId?: string | null;
  startedAt: Date;
  endedAt?: Date | null;
  durationSeconds?: number | null;
  distanceM?: number | null;
  activeKcal?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  elevationGainM?: number | null;
  indoor?: boolean | null;
  arrivedAt?: Date | null;
  place?: string | null;
  routineId?: string | null;
  light?: boolean;
  equipmentId?: string | null;
  feeling?: number | null;
  notes?: string | null;
  runTemplateId?: string | null;
  planSeriesId?: string | null;
};

async function routineName(db: Queryable, routineId: string | null | undefined): Promise<string | null> {
  if (!routineId) return null;
  return (await db.query<{ name: string }>(`SELECT name FROM sport_routines WHERE id = $1`, [routineId])).rows[0]?.name ?? null;
}

/** Écrit une séance (élément + ligne) ; exporté pour l'import de l'archive Strava (treks.ts). */
export async function insertWorkout(client: PoolClient, data: NewWorkout, actor: Actor): Promise<string> {
  const title = workoutTitle({
    sport: data.sport,
    activityName: data.activityName,
    routineName: await routineName(client, data.routineId),
    distanceM: data.distanceM,
    status: data.status,
  });
  const item = await createItem(
    client,
    {
      kind: "workout",
      title,
      summary: data.notes ?? null,
      contextId: await sportContext(client),
      source: data.source === "apple_health" ? "apple-health" : data.source === "strava_archive" ? "strava" : "sylas",
      occurredAt: data.startedAt,
    },
    actor,
  );
  const equipmentId = data.equipmentId === undefined ? await defaultEquipment(client, data.sport) : data.equipmentId;
  await client.query(
    `INSERT INTO workouts (item_id, sport, activity_name, source, status, health_workout_id, started_at, ended_at, duration_seconds, distance_m,
                           active_kcal, avg_hr, max_hr, elevation_gain_m, indoor, arrived_at, place, routine_id, light, equipment_id, feeling, notes,
                           run_template_id, plan_series_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)`,
    [
      item.id,
      data.sport,
      data.activityName.slice(0, 120),
      data.source,
      data.status,
      data.healthWorkoutId ?? null,
      data.startedAt,
      data.endedAt ?? null,
      data.durationSeconds ?? null,
      data.distanceM ?? null,
      data.activeKcal ?? null,
      data.avgHr ?? null,
      data.maxHr ?? null,
      data.elevationGainM ?? null,
      data.indoor ?? null,
      data.arrivedAt ?? null,
      data.place ?? null,
      data.routineId ?? null,
      data.light ?? false,
      equipmentId,
      data.feeling ?? null,
      data.notes ?? null,
      data.runTemplateId ?? null,
      data.planSeriesId ?? null,
    ],
  );
  if (data.status === "done" && data.routineId) await freezeRoutine(client, item.id);
  return item.id;
}

/** Recalcule le titre de l'élément (séance de la rotation, distance, état) et le résumé (notes). */
async function refreshItem(client: PoolClient, id: string, actor: Actor): Promise<void> {
  const row = (await client.query<Row>(`${SELECT} WHERE w.item_id = $1`, [id])).rows[0];
  if (!row) return;
  const title = workoutTitle({
    sport: row.sport,
    activityName: row.activity_name,
    routineName: row.routine_name,
    distanceM: row.distance_m,
    status: row.status,
  });
  await updateItem(client, id, { title, summary: row.notes ?? "", occurredAt: row.started_at }, actor);
}

/**
 * Fige la séance type sur une séance faite (plan unique 40) : modifier,
 * dupliquer ou retirer le modèle ensuite ne réécrit pas l'historique. Sans
 * `refresh`, un instantané déjà pris pour la même séance type est gardé
 * (renvoi d'Apple Santé, confirmation tardive) ; avec, il est repris du modèle
 * actuel, parce qu'Alex vient de rattacher la séance à une séance type.
 */
async function freezeRoutine(client: PoolClient, id: string, options: { refresh?: boolean } = {}): Promise<void> {
  const row = (
    await client.query<{ status: string; routine_id: string | null; light: boolean; snapshot_routine: string | null }>(
      `SELECT status, routine_id, light, routine_snapshot->>'routineId' AS snapshot_routine FROM workouts WHERE item_id = $1`,
      [id],
    )
  ).rows[0];
  if (!row || row.status !== "done") return;
  if (!row.routine_id) {
    await client.query(`UPDATE workouts SET routine_snapshot = NULL WHERE item_id = $1 AND routine_snapshot IS NOT NULL`, [id]);
    return;
  }
  if (row.snapshot_routine === row.routine_id && !options.refresh) {
    // Seule la version (allégée ou non) a pu changer : elle se note sans relire le modèle.
    await client.query(
      `UPDATE workouts SET routine_snapshot = jsonb_set(routine_snapshot, '{light}', to_jsonb(light)) WHERE item_id = $1`,
      [id],
    );
    return;
  }
  const snapshot = await routineSnapshot(client, row.routine_id, row.light);
  await client.query(`UPDATE workouts SET routine_snapshot = $2 WHERE item_id = $1`, [id, snapshot ? JSON.stringify(snapshot) : null]);
}

/** Fige le modèle de sortie sur une séance faite (plan unique 42), comme la séance type. */
export async function freezeRun(client: PoolClient, id: string): Promise<void> {
  await client.query(
    `UPDATE workouts w SET run_snapshot = jsonb_build_object('version', 1, 'templateId', t.id, 'name', t.name, 'kind', t.kind, 'blocks', t.blocks)
       FROM sport_run_templates t
      WHERE w.item_id = $1 AND w.status = 'done' AND w.run_snapshot IS NULL AND t.id = w.run_template_id`,
    [id],
  );
}

/** Écart accepté entre l'heure prévue dans l'agenda et la séance réelle. */
export const PLANNED_MATCH_HOURS = 3;

/**
 * La séance planifiée que cette séance réelle accomplit (plan unique 42) : un
 * rendez-vous encore vivant (ni supprimé, ni en suppression) qui commence à
 * trois heures près, d'une section compatible (une séance de salle pour la
 * salle, une course pour une course, le même sport pour le reste). La plus
 * proche gagne. Déplacer le rendez-vous déplace donc la séance attendue :
 * on lit l'heure du rendez-vous, pas celle notée à la planification.
 */
async function plannedFor(client: PoolClient, w: { sport: Sport; startedAt: Date; indoor?: boolean | null }): Promise<string | null> {
  const rows = (
    await client.query<{ item_id: string; sport: Sport; routine_id: string | null }>(
      `SELECT w.item_id, w.sport, w.routine_id
         FROM workouts w
         JOIN items i ON i.id = w.item_id
         JOIN item_links l ON l.from_item_id = w.item_id AND l.relation = 'planned_in'
         JOIN calendar_events e ON e.item_id = l.to_item_id
         JOIN items ei ON ei.id = e.item_id
        WHERE w.status = 'planned' AND i.archived_at IS NULL AND ei.archived_at IS NULL AND e.sync_state <> 'pending_delete'
          AND e.starts_at BETWEEN $1 AND $2
        ORDER BY abs(extract(epoch FROM e.starts_at - $3::timestamptz)), w.started_at, w.item_id
        FOR UPDATE OF w`,
      [
        new Date(w.startedAt.getTime() - PLANNED_MATCH_HOURS * 3_600_000),
        new Date(w.startedAt.getTime() + PLANNED_MATCH_HOURS * 3_600_000),
        w.startedAt,
      ],
    )
  ).rows;
  const gym = isGymSport(w.sport, w.indoor ?? null);
  const match = rows.find((p) => (p.routine_id || isGymSport(p.sport, null) ? gym : p.sport === w.sport || w.sport === "other"));
  return match?.item_id ?? null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const manualWorkoutSchema = z.object({
  sport: z.enum(SPORT_IDS),
  activityName: optionalText(120),
  day: z.string().refine(isLocalDate, "date invalide"),
  time: z.string().refine(isLocalTime, "heure invalide"),
  durationMinutes: z.number().int().min(1).max(1440),
  distanceKm: z.number().min(0).max(2000).nullish(),
  routineId: z.uuid().nullish(),
  light: z.boolean().default(false),
  feeling: z.number().int().min(1).max(5).nullish(),
  notes: optionalText(4000),
});

export async function createManualWorkout(db: Queryable, input: z.input<typeof manualWorkoutSchema>, actor: Actor): Promise<string> {
  const data = manualWorkoutSchema.parse(input);
  const startedAt = zonedTimeToInstant(data.day, data.time);
  if (startedAt.getTime() > Date.now() + 60 * 60_000) throw new AppError("INVALID_INPUT", "une séance ne peut pas être dans le futur");
  return withTransaction(db, async (client) => {
    if (data.routineId && !(await routineName(client, data.routineId)))
      throw new AppError("INVALID_INPUT", "séance de la rotation inconnue");
    const id = await insertWorkout(
      client,
      {
        sport: data.sport,
        activityName: data.activityName ?? (data.routineId ? "Séance de salle" : data.sport),
        source: "manual",
        status: "done",
        startedAt,
        endedAt: new Date(startedAt.getTime() + data.durationMinutes * 60_000),
        durationSeconds: data.durationMinutes * 60,
        distanceM: data.distanceKm ? Math.round(data.distanceKm * 1000) : null,
        routineId: data.routineId ?? null,
        light: data.light,
        feeling: data.feeling ?? null,
        notes: data.notes,
      },
      actor,
    );
    await emitEvent(client, {
      type: "sport.workout_recorded",
      actor,
      itemId: id,
      payload: { source: "manual", sport: data.sport, via: "manual" },
    });
    return id;
  });
}

export const workoutPatchSchema = z.object({
  sport: z.enum(SPORT_IDS).optional(),
  routineId: z.uuid().nullable().optional(),
  light: z.boolean().optional(),
  feeling: z.number().int().min(1).max(5).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  equipmentId: z.uuid().nullable().optional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  distanceKm: z.number().min(0).max(2000).nullable().optional(),
});

/** Ce qu'Alex corrige sur une séance ; un renvoi d'Apple Santé ne l'écrase pas. */
export async function updateWorkout(db: Queryable, id: string, input: z.input<typeof workoutPatchSchema>, actor: Actor): Promise<Workout> {
  const patch = workoutPatchSchema.parse(input);
  return withTransaction(db, async (client) => {
    const current = await getWorkout(client, id);
    if (!current) throw new AppError("NOT_FOUND", "séance introuvable");
    if (patch.routineId && !(await routineName(client, patch.routineId)))
      throw new AppError("INVALID_INPUT", "séance de la rotation inconnue");
    if (patch.equipmentId) {
      const exists = (await client.query(`SELECT 1 FROM sport_equipment WHERE id = $1`, [patch.equipmentId])).rowCount;
      if (!exists) throw new AppError("INVALID_INPUT", "matériel inconnu");
    }
    const sets: string[] = [];
    const params: unknown[] = [id];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (patch.sport !== undefined) set("sport", patch.sport);
    if (patch.routineId !== undefined) set("routine_id", patch.routineId);
    if (patch.light !== undefined) set("light", patch.light);
    if (patch.feeling !== undefined) set("feeling", patch.feeling);
    if (patch.notes !== undefined) set("notes", patch.notes || null);
    if (patch.equipmentId !== undefined) set("equipment_id", patch.equipmentId);
    if (patch.durationMinutes !== undefined) {
      set("duration_seconds", patch.durationMinutes === null ? null : patch.durationMinutes * 60);
      set("ended_at", patch.durationMinutes === null ? null : new Date(current.startedAt.getTime() + patch.durationMinutes * 60_000));
    }
    if (patch.distanceKm !== undefined) set("distance_m", patch.distanceKm === null ? null : Math.round(patch.distanceKm * 1000));
    if (!sets.length) return current;
    await client.query(`UPDATE workouts SET ${sets.join(", ")} WHERE item_id = $1`, params);
    if (patch.routineId !== undefined || patch.light !== undefined)
      await freezeRoutine(client, id, { refresh: patch.routineId !== undefined });
    await refreshItem(client, id, actor);
    await emitEvent(client, { type: "sport.workout_changed", actor, itemId: id, payload: { fields: Object.keys(patch) } });
    return (await getWorkout(client, id))!;
  });
}

/** Arrivée confirmée : « j'ai fait ma séance » (durée facultative). */
export async function confirmWorkout(
  db: Queryable,
  id: string,
  input: { durationMinutes?: number | null },
  actor: Actor,
): Promise<Workout> {
  const minutes = z.number().int().min(1).max(600).nullish().parse(input.durationMinutes);
  return withTransaction(db, async (client) => {
    const current = await getWorkout(client, id);
    if (!current) throw new AppError("NOT_FOUND", "séance introuvable");
    if (current.status !== "pending") throw new AppError("CONFLICT", "cette séance est déjà confirmée");
    await client.query(
      `UPDATE workouts SET status = 'done', duration_seconds = coalesce($2, duration_seconds),
              ended_at = CASE WHEN $2::int IS NULL THEN ended_at ELSE started_at + make_interval(secs => $2) END
        WHERE item_id = $1`,
      [id, minutes ? minutes * 60 : null],
    );
    await freezeRoutine(client, id);
    await freezeRun(client, id);
    await refreshItem(client, id, actor);
    await emitEvent(client, {
      type: "sport.workout_recorded",
      actor,
      itemId: id,
      payload: { source: current.source, sport: current.sport, via: "confirmation" },
    });
    return (await getWorkout(client, id))!;
  });
}

/** Arrivée sans séance (passage éclair, oubli de sortie de la zone) : écartée du journal. */
export async function dismissWorkout(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const current = await getWorkout(client, id);
    if (!current) throw new AppError("NOT_FOUND", "séance introuvable");
    if (current.status !== "pending") throw new AppError("CONFLICT", "seule une arrivée à confirmer peut être écartée");
    await client.query(`UPDATE workouts SET status = 'dismissed' WHERE item_id = $1`, [id]);
    await emitEvent(client, { type: "sport.workout_dismissed", actor, itemId: id, payload: {} });
    await archiveItem(client, id, actor);
  });
}

/** Retire une séance du journal (doublon, erreur) ; un renvoi d'Apple Santé ne la fait pas revenir. */
export async function removeWorkout(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getWorkout(client, id))) throw new AppError("NOT_FOUND", "séance introuvable");
    await archiveItem(client, id, actor);
  });
}

export const arrivalSchema = z.object({
  lieu: z.string().trim().max(80).nullish(),
  place: z.string().trim().max(80).nullish(),
});

export type ArrivalResult = {
  workout: Workout;
  created: boolean;
  routine: Routine | null;
  /** Passages reçus pour cette visite, et la durée qu'ils laissent estimer (30/12/2026). */
  checkins: number;
  estimate: VisitEstimate | null;
};

/** Note un passage à la salle pour cette séance ; un second dans les 2 minutes est le même. */
async function addCheckin(db: Queryable, workoutId: string, at: Date): Promise<boolean> {
  const added = await db.query(
    `INSERT INTO workout_checkins (workout_id, at)
     SELECT $1, $2 WHERE NOT EXISTS (
       SELECT 1 FROM workout_checkins c WHERE c.workout_id = $1 AND c.at > $2::timestamptz - make_interval(secs => $3))
     ON CONFLICT DO NOTHING`,
    [workoutId, at, CHECKIN_MIN_GAP_SECONDS],
  );
  return (added.rowCount ?? 0) > 0;
}

/** Les passages de ces séances, et la durée qu'ils laissent estimer. Une séance sans passage n'y est pas. */
export async function visitEstimates(
  db: Queryable,
  workoutIds: readonly string[],
): Promise<Map<string, { checkins: number; estimate: VisitEstimate | null }>> {
  const out = new Map<string, { checkins: number; estimate: VisitEstimate | null }>();
  if (!workoutIds.length) return out;
  const rows = (
    await db.query<{ workout_id: string; times: Date[] }>(
      `SELECT workout_id, array_agg(at ORDER BY at) AS times FROM workout_checkins WHERE workout_id = ANY($1::uuid[]) GROUP BY workout_id`,
      [workoutIds],
    )
  ).rows;
  for (const r of rows) out.set(r.workout_id, { checkins: r.times.length, estimate: estimateVisit(r.times) });
  return out;
}

/**
 * Arrivée à la salle (Raccourci « en arrivant à la Basic-Fit », jeton de
 * portée « sport ») : une séance « à confirmer » avec la séance suivante de la
 * rotation. Une seconde arrivée dans les 3 heures rend la même séance ; une
 * séance de salle déjà reçue d'Apple Santé dans les 3 dernières heures reçoit
 * seulement l'heure d'arrivée.
 */
export async function recordArrival(
  db: Queryable,
  input: z.input<typeof arrivalSchema>,
  actor: Actor,
  options: { now?: Date } = {},
): Promise<ArrivalResult> {
  const data = arrivalSchema.parse(input);
  const place = data.lieu || data.place || "Basic-Fit";
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - ARRIVAL_DEDUPE_HOURS * 3_600_000);
  return withTransaction(db, async (client) => {
    const routines = await listRoutines(client);
    /** Note le passage, puis rend la séance avec ses passages et la durée estimée. */
    const result = async (id: string, created: boolean, routine?: Routine | null): Promise<ArrivalResult> => {
      const workout = (await getWorkout(client, id))!;
      // Une séance déjà faite (la montre a parlé) n'a plus besoin de passages.
      if (workout.status === "pending" && (await addCheckin(client, id, now)) && !created) {
        await emitEvent(client, { type: "sport.checkin_noted", actor, itemId: id, payload: {} });
      }
      const visit = (await visitEstimates(client, [id])).get(id);
      return {
        workout,
        created,
        routine: routine === undefined ? (routines.find((r) => r.id === workout.routineId) ?? null) : routine,
        checkins: visit?.checkins ?? 0,
        estimate: visit?.estimate ?? null,
      };
    };
    // La même visite : arrivée il y a moins de 3 heures, ou dernier passage il y a moins de 3 heures (une longue
    // séance pointée régulièrement reste une seule séance, même confirmée avant de quitter la salle).
    const recent = (
      await client.query<{ item_id: string }>(
        `SELECT w.item_id FROM workouts w JOIN items i ON i.id = w.item_id
          WHERE i.archived_at IS NULL AND w.status IN ('done', 'pending')
            AND (w.arrived_at >= $1 OR EXISTS (
                  SELECT 1 FROM workout_checkins c WHERE c.workout_id = w.item_id AND c.at >= $1))
          ORDER BY w.arrived_at DESC LIMIT 1`,
        [since],
      )
    ).rows[0];
    if (recent) return result(recent.item_id, false);
    const already = (
      await client.query<{ item_id: string; sport: Sport; indoor: boolean | null; routine_id: string | null }>(
        `SELECT w.item_id, w.sport, w.indoor, w.routine_id FROM workouts w JOIN items i ON i.id = w.item_id
          WHERE i.archived_at IS NULL AND w.status = 'done' AND w.started_at BETWEEN $1 AND $2
          ORDER BY w.started_at DESC`,
        [since, now],
      )
    ).rows.find((w) => isGymSport(w.sport, w.indoor));
    if (already) {
      const routine = already.routine_id ? null : nextRoutine(routines, await lastDoneRoutineId(client));
      await client.query(`UPDATE workouts SET arrived_at = $2, place = $3, routine_id = coalesce(routine_id, $4) WHERE item_id = $1`, [
        already.item_id,
        now,
        place,
        routine?.id ?? null,
      ]);
      await refreshItem(client, already.item_id, actor);
      await emitEvent(client, { type: "sport.arrival_noted", actor, itemId: already.item_id, payload: { routine: Boolean(routine) } });
      return result(already.item_id, false);
    }
    // Plan unique 42 : une séance de salle prévue dans l'agenda devient cette arrivée (une seule séance, liée au rendez-vous).
    const planned = await plannedFor(client, { sport: "strength", startedAt: now, indoor: true });
    if (planned) {
      const next = nextRoutine(routines, await lastDoneRoutineId(client));
      await client.query(
        `UPDATE workouts SET status = 'pending', source = 'basic_fit', activity_name = $2, place = $2, started_at = $3, arrived_at = $3,
                indoor = true, routine_id = coalesce(routine_id, $4)
          WHERE item_id = $1`,
        [planned, place, now, next?.id ?? null],
      );
      await refreshItem(client, planned, actor);
      const workout = (await getWorkout(client, planned))!;
      await emitEvent(client, { type: "sport.arrival_noted", actor, itemId: planned, payload: { routine: Boolean(workout.routineId) } });
      // « created » : c'est le premier passage de cette visite, pas un passage de plus.
      return { ...(await result(planned, true)), created: false };
    }
    const routine = nextRoutine(routines, await lastDoneRoutineId(client));
    const id = await insertWorkout(
      client,
      {
        sport: "strength",
        activityName: place,
        source: "basic_fit",
        status: "pending",
        startedAt: now,
        arrivedAt: now,
        place,
        indoor: true,
        routineId: routine?.id ?? null,
      },
      actor,
    );
    await emitEvent(client, { type: "sport.arrival_noted", actor, itemId: id, payload: { routine: Boolean(routine) } });
    return result(id, true, routine);
  });
}

export type HealthUpsertResult = {
  created: number;
  updated: number;
  merged: number;
  /** Même activité reçue sous un autre identifiant (montre Garmin et iPhone, par exemple) : rattachée, comptée une fois. */
  duplicates: number;
  createdIds: string[];
};

/** Deux enregistrements de la même activité : même sport (ou l'un « autre »), début à 10 minutes près, durées proches. */
export const DUPLICATE_START_MINUTES = 10;
export function sameActivity(
  a: { sport: Sport; startedAt: Date; durationSeconds: number | null },
  b: { sport: Sport; startedAt: Date; durationSeconds: number | null },
): boolean {
  if (a.sport !== b.sport && a.sport !== "other" && b.sport !== "other") return false;
  if (Math.abs(a.startedAt.getTime() - b.startedAt.getTime()) > DUPLICATE_START_MINUTES * 60_000) return false;
  if (a.durationSeconds && b.durationSeconds) {
    const ratio = a.durationSeconds / b.durationSeconds;
    if (ratio < 0.75 || ratio > 1 / 0.75) return false;
  }
  return true;
}

/**
 * Range les séances reçues d'Apple Santé (dans la transaction de l'appelant
 * s'il en donne une). Ordre de décision pour chaque séance :
 * 1. déjà connue (identifiant Apple) : mesures mises à jour, rien d'autre ;
 * 2. séance de salle et arrivée « à confirmer » juste avant : fusion, la
 *    séance est faite et garde sa séance de la rotation ;
 * 3. sinon, nouvelle séance faite (une séance de musculation d'au moins
 *    20 minutes prend la séance suivante de la rotation, si aucune n'est
 *    déjà faite ce jour-là).
 */
export async function upsertHealthWorkouts(db: Queryable, workouts: readonly HealthWorkout[], actor: Actor): Promise<HealthUpsertResult> {
  return withTransaction(db, async (client) => {
    const result: HealthUpsertResult = { created: 0, updated: 0, merged: 0, duplicates: 0, createdIds: [] };
    const sorted = [...workouts].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    for (const w of sorted) {
      const known = (
        await client.query<{ item_id: string; primary: boolean; merged: boolean }>(
          `SELECT item_id, health_workout_id = $1 AS primary, cardinality(health_alias_ids) > 0 AS merged
             FROM workouts WHERE health_workout_id = $1 OR $1 = ANY(health_alias_ids) FOR UPDATE`,
          [w.healthId],
        )
      ).rows[0];
      if (known) {
        // Séance reçue deux fois (plan 39) : la copie ne fait que combler les vides, et la source
        // d'origine n'efface pas ce que la copie a apporté. Sinon chaque nouvel envoi des deux
        // sources réécrirait l'une par l'autre, à chaque synchronisation.
        const fill = !known.primary ? "fill" : known.merged ? "keep" : "replace";
        const set = (column: string, param: string) =>
          fill === "fill" ? `coalesce(${column}, ${param})` : fill === "keep" ? `coalesce(${param}, ${column})` : param;
        const columns = ["ended_at", "duration_seconds", "distance_m", "active_kcal", "avg_hr", "max_hr", "elevation_gain_m", "indoor"];
        const values = columns.map((c, i) => set(c, `$${i + 2}`));
        const name = fill === "fill" ? "coalesce(activity_name, $10)" : "$10";
        const changed = await client.query(
          `UPDATE workouts SET ${columns.map((c, i) => `${c} = ${values[i]}`).join(", ")}, activity_name = ${name}
            WHERE item_id = $1
              AND (${columns.join(", ")}, activity_name)
                  IS DISTINCT FROM (${values.join(", ")}, ${name})`,
          [known.item_id, w.endedAt, w.durationSeconds, w.distanceM, w.activeKcal, w.avgHr, w.maxHr, w.elevationGainM, w.indoor, w.name],
        );
        if (changed.rowCount) {
          result.updated++;
          const archived = (await client.query(`SELECT 1 FROM items WHERE id = $1 AND archived_at IS NOT NULL`, [known.item_id])).rowCount;
          if (!archived) await refreshItem(client, known.item_id, actor);
        }
        continue;
      }

      // La même activité, déjà reçue d'une autre source d'Apple Santé ou venue de l'archive Strava (01/01/2027 :
      // l'export complet de l'app Santé rapporte aussi les sorties de Strava) : on la complète sans rien écraser.
      const nearby = (
        await client.query<{ item_id: string; sport: Sport; started_at: Date; duration_seconds: number | null }>(
          `SELECT w.item_id, w.sport, w.started_at, w.duration_seconds FROM workouts w JOIN items i ON i.id = w.item_id
            WHERE w.status = 'done' AND (w.health_workout_id IS NOT NULL OR w.strava_activity_id IS NOT NULL)
              AND i.archived_at IS NULL
              AND w.started_at BETWEEN $1 AND $2
            ORDER BY abs(extract(epoch FROM w.started_at - $3::timestamptz)) FOR UPDATE OF w`,
          [
            new Date(w.startedAt.getTime() - DUPLICATE_START_MINUTES * 60_000),
            new Date(w.startedAt.getTime() + DUPLICATE_START_MINUTES * 60_000),
            w.startedAt,
          ],
        )
      ).rows.find((r) => sameActivity({ sport: r.sport, startedAt: r.started_at, durationSeconds: r.duration_seconds }, w));
      if (nearby) {
        await client.query(
          `UPDATE workouts SET health_alias_ids = array_append(health_alias_ids, $2),
                  ended_at = coalesce(ended_at, $3), duration_seconds = coalesce(duration_seconds, $4),
                  distance_m = coalesce(distance_m, $5), active_kcal = coalesce(active_kcal, $6), avg_hr = coalesce(avg_hr, $7),
                  max_hr = coalesce(max_hr, $8), elevation_gain_m = coalesce(elevation_gain_m, $9), indoor = coalesce(indoor, $10)
            WHERE item_id = $1`,
          [
            nearby.item_id,
            w.healthId,
            w.endedAt,
            w.durationSeconds,
            w.distanceM,
            w.activeKcal,
            w.avgHr,
            w.maxHr,
            w.elevationGainM,
            w.indoor,
          ],
        );
        await refreshItem(client, nearby.item_id, actor);
        await emitEvent(client, {
          type: "sport.workout_changed",
          actor,
          itemId: nearby.item_id,
          payload: { fields: ["duplicate_source"] },
        });
        result.duplicates++;
        continue;
      }

      if (isGymSport(w.sport, w.indoor)) {
        const pending = (
          await client.query<{ item_id: string; sport: Sport }>(
            `SELECT w.item_id, w.sport FROM workouts w JOIN items i ON i.id = w.item_id
              WHERE w.status = 'pending' AND i.archived_at IS NULL
                AND w.arrived_at BETWEEN $1 AND $2
              ORDER BY w.arrived_at DESC LIMIT 1 FOR UPDATE OF w`,
            [
              new Date(w.startedAt.getTime() - MERGE_BEFORE_HOURS * 3_600_000),
              new Date(w.startedAt.getTime() + MERGE_AFTER_MINUTES * 60_000),
            ],
          )
        ).rows[0];
        if (pending) {
          await client.query(
            `UPDATE workouts SET status = 'done', health_workout_id = $2, sport = $3, activity_name = $4, started_at = $5, ended_at = $6,
                    duration_seconds = $7, distance_m = $8, active_kcal = $9, avg_hr = $10, max_hr = $11, elevation_gain_m = $12,
                    indoor = coalesce($13, indoor)
              WHERE item_id = $1`,
            [
              pending.item_id,
              w.healthId,
              w.sport === "other" ? pending.sport : w.sport,
              w.name,
              w.startedAt,
              w.endedAt,
              w.durationSeconds,
              w.distanceM,
              w.activeKcal,
              w.avgHr,
              w.maxHr,
              w.elevationGainM,
              w.indoor,
            ],
          );
          await freezeRoutine(client, pending.item_id);
          await refreshItem(client, pending.item_id, actor);
          await emitEvent(client, {
            type: "sport.workout_recorded",
            actor,
            itemId: pending.item_id,
            payload: { source: "basic_fit", sport: w.sport, via: "merge" },
          });
          result.merged++;
          continue;
        }
      }

      // Plan unique 42 : la séance prévue dans l'agenda devient cette séance, au lieu d'en créer une seconde.
      const planned = await plannedFor(client, w);
      if (planned) {
        await client.query(
          `UPDATE workouts SET status = 'done', source = 'apple_health', health_workout_id = $2, sport = CASE WHEN $3 = 'other' THEN sport ELSE $3 END,
                  activity_name = $4, started_at = $5, ended_at = $6, duration_seconds = $7, distance_m = $8, active_kcal = $9,
                  avg_hr = $10, max_hr = $11, elevation_gain_m = $12, indoor = coalesce($13, indoor)
            WHERE item_id = $1`,
          [
            planned,
            w.healthId,
            w.sport,
            w.name,
            w.startedAt,
            w.endedAt,
            w.durationSeconds,
            w.distanceM,
            w.activeKcal,
            w.avgHr,
            w.maxHr,
            w.elevationGainM,
            w.indoor,
          ],
        );
        await freezeRoutine(client, planned);
        await freezeRun(client, planned);
        await refreshItem(client, planned, actor);
        await emitEvent(client, {
          type: "sport.workout_recorded",
          actor,
          itemId: planned,
          payload: { source: "apple_health", sport: w.sport, via: "merge" },
        });
        result.merged++;
        continue;
      }

      let routineId: string | null = null;
      if ((w.sport === "strength" || w.sport === "calisthenics") && (w.durationSeconds ?? 0) >= AUTO_ROUTINE_MIN_SECONDS) {
        const day = localDate(w.startedAt);
        if ((await doneRoutineOn(client, day)) === undefined) {
          routineId = nextRoutine(await listRoutines(client), await lastDoneRoutineId(client))?.id ?? null;
        }
      }
      const id = await insertWorkout(
        client,
        {
          sport: w.sport,
          activityName: w.name,
          source: "apple_health",
          status: "done",
          healthWorkoutId: w.healthId,
          startedAt: w.startedAt,
          endedAt: w.endedAt,
          durationSeconds: w.durationSeconds,
          distanceM: w.distanceM,
          activeKcal: w.activeKcal,
          avgHr: w.avgHr,
          maxHr: w.maxHr,
          elevationGainM: w.elevationGainM,
          indoor: w.indoor,
          routineId,
        },
        actor,
      );
      await emitEvent(client, {
        type: "sport.workout_recorded",
        actor,
        itemId: id,
        payload: { source: "apple_health", sport: w.sport, via: "apple_health" },
      });
      result.created++;
      result.createdIds.push(id);
    }
    return result;
  });
}

/** Records battus, notés sur la séance par la règle « Séance enregistrée seule ». */
export async function setRecordFlags(db: Queryable, id: string, flags: readonly string[]): Promise<void> {
  await db.query(`UPDATE workouts SET record_flags = $2 WHERE item_id = $1`, [id, [...flags]]);
}
