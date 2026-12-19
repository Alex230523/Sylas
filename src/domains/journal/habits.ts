import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { addDays, isLocalDate, localDate, weekdayOf } from "../../lib/time";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { readMetric } from "../health/metrics";
import {
  autoRuleMet,
  autoRuleSchema,
  bedtimeValue,
  completionRate,
  doneDaysOf,
  habitCells,
  habitStats,
  habitStreak,
  isScheduledOn,
  measureSchema,
  periodDays,
  weekCount,
  type AutoRule,
  type DayFacts,
  type HabitCell,
  type HabitFrequency,
  type HabitMeasure,
  type HabitObservations,
  type HabitPeriod,
  type HabitStats,
} from "./format";

/**
 * Habitudes (ADR 0029) : définies dans SYLAS ou importées du Habits Tracker
 * de Notion ; cochées à la main, ou seules quand une règle est remplie
 * (séance, nuit, pas, pleine conscience). Une coche automatique ne revient
 * jamais sur un choix d'Alex : une habitude décochée exprès le reste.
 */
export type Habit = {
  id: string;
  name: string;
  position: number;
  frequency: HabitFrequency;
  weekdays: number[];
  timesPerWeek: number | null;
  autoRule: AutoRule | null;
  source: "sylas" | "notion";
  /**
   * Jours prévus (1 = lundi … 7 = dimanche) : où Alex compte la faire (Salle lundi, mercredi, vendredi). À part
   * de la fréquence : une habitude « tous les jours » le reste, sa série et sa réussite ne changent pas (plan unique 03).
   */
  plannedWeekdays: number[];
  /** Ce qu'elle mesure et sa cible (plan unique 23) ; null : une habitude à cocher. */
  measure: HabitMeasure | null;
};

export type HabitDay = {
  habit: Habit;
  /** Aujourd'hui : coché, décoché exprès, ou rien. */
  state: "done" | "undone" | "none";
  automatic: boolean;
  scheduled: boolean;
  /** Aujourd'hui est l'un de ses jours prévus. */
  planned: boolean;
  streak: { value: number; unit: "jours" | "semaines" };
  /** Réussite sur 30 jours (0 à 1), null sans jour prévu. */
  rate30: number | null;
  /** Habitude « N fois par semaine » : coches de la semaine. */
  weekDone: number;
  /** Les 14 derniers jours, du plus ancien à aujourd'hui (pour la petite frise). */
  recent: { day: string; done: boolean; scheduled: boolean }[];
  /**
   * La mesure notée (plan unique 23) : aujourd'hui, ou hier soir pour l'heure du dernier écran
   * (`value` null : rien de noté). Null pour une habitude sans mesure, ou dont les minutes viennent
   * d'Apple Santé : Aujourd'hui ne montre pas de mesure de santé.
   */
  measured: { day: string; value: number | null } | null;
};

type Row = {
  id: string;
  name: string;
  position: number;
  frequency: HabitFrequency;
  weekdays: number[];
  times_per_week: number | null;
  auto_rule: unknown;
  source: "sylas" | "notion";
  planned_weekdays: number[];
  measure: unknown;
};

function toHabit(r: Row): Habit {
  const rule = r.auto_rule ? autoRuleSchema.safeParse(r.auto_rule) : null;
  return {
    id: r.id,
    name: r.name,
    position: r.position,
    frequency: r.frequency,
    weekdays: r.weekdays,
    timesPerWeek: r.times_per_week,
    autoRule: rule?.success ? rule.data : null,
    source: r.source,
    plannedWeekdays: r.planned_weekdays,
    measure: r.measure ? (measureSchema.safeParse(r.measure).data ?? null) : null,
  };
}

export async function listHabits(db: Queryable): Promise<Habit[]> {
  return (
    await db.query<Row>(
      `SELECT id, name, position, frequency, weekdays, times_per_week, auto_rule, source, planned_weekdays, measure
         FROM habits WHERE archived_at IS NULL ORDER BY position, created_at`,
    )
  ).rows.map(toHabit);
}

/**
 * Ce qu'on sait de chaque habitude depuis `from` : ses coches (faite, ou décochée exprès) et ses
 * mesures notées. Les minutes d'Apple Santé ne s'ajoutent qu'avec le trousseau (reconfirmation) :
 * elles sont chiffrées, et chaque lecture se note au journal d'audit, sans valeur.
 */
async function observationsSince(
  db: Queryable,
  habits: readonly Habit[],
  from: string,
  to: string,
  keyring: Keyring | null = null,
): Promise<Map<string, HabitObservations>> {
  const [checks, values] = await Promise.all([
    db.query<{ habit_id: string; day: string; done: boolean }>(
      `SELECT habit_id, day::text AS day, done FROM habit_checks WHERE day >= $1`,
      [from],
    ),
    db.query<{ habit_id: string; day: string; value: string }>(
      `SELECT habit_id, day::text AS day, value::text FROM habit_measures WHERE day >= $1`,
      [from],
    ),
  ]);
  const out = new Map<string, HabitObservations & { checks: Map<string, boolean>; values: Map<string, number> }>();
  for (const habit of habits) out.set(habit.id, { checks: new Map(), values: new Map(), measure: habit.measure });
  for (const r of checks.rows) out.get(r.habit_id)?.checks.set(r.day, r.done);
  for (const r of values.rows) {
    const data = out.get(r.habit_id);
    // Une habitude passée en minutes d'Apple Santé ne relit pas d'anciennes saisies : une seule source à la fois.
    if (data && !(data.measure?.kind === "minutes" && data.measure.source === "apple_sante")) data.values.set(r.day, Number(r.value));
  }
  const fromHealth = habits.filter((h) => h.measure?.kind === "minutes" && h.measure.source === "apple_sante");
  if (keyring && fromHealth.length) {
    const mindful = await readMetric(db, keyring, "mindful", from, to);
    await audit(db, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "habitudes" } });
    for (const habit of fromHealth) for (const p of mindful) out.get(habit.id)!.values.set(p.day, p.value);
  }
  return out;
}

/** Le tableau du jour : chaque habitude, son état, sa série, sa réussite sur 30 jours, sa mesure notée. */
export async function habitBoard(db: Queryable, today = localDate()): Promise<HabitDay[]> {
  const habits = await listHabits(db);
  const observations = await observationsSince(db, habits, addDays(today, -400), today);
  const todayChecks = await db.query<{ habit_id: string; done: boolean; source: string }>(
    `SELECT habit_id, done, source FROM habit_checks WHERE day = $1`,
    [today],
  );
  const checks = new Map(todayChecks.rows.map((r) => [r.habit_id, r]));
  return habits.map((habit) => {
    const data = observations.get(habit.id)!;
    const days = doneDaysOf(data);
    const check = checks.get(habit.id);
    // Le dernier écran d'aujourd'hui n'est connu que ce soir : la ligne montre celui d'hier soir.
    const measuredDay = habit.measure?.kind === "bedtime" ? addDays(today, -1) : today;
    const fromHealth = habit.measure?.kind === "minutes" && habit.measure.source === "apple_sante";
    return {
      habit,
      state: check ? (check.done ? "done" : "undone") : days.has(today) ? "done" : "none",
      automatic: check?.source === "auto",
      scheduled: isScheduledOn(habit, today),
      planned: habit.plannedWeekdays.includes(weekdayOf(today) + 1),
      streak: habitStreak(habit, days, today),
      rate30: completionRate(habit, days, today, 30),
      weekDone: weekCount(days, today),
      recent: Array.from({ length: 14 }, (_, i) => {
        const day = addDays(today, i - 13);
        return { day, done: days.has(day), scheduled: isScheduledOn(habit, day) };
      }),
      measured: habit.measure && !fromHealth ? { day: measuredDay, value: data.values.get(measuredDay) ?? null } : null,
    };
  });
}

export type HabitHistoryRow = { habit: Habit; cells: HabitCell[]; streak: HabitDay["streak"]; rate: number | null; stats: HabitStats };

/**
 * L'historique des habitudes sur une période (fenêtre « Historique », lot 14B ; plan unique 23) :
 * les cases, la série en cours, et ce qui se vérifie sur la période (part tenue sur les jours
 * observés, plus longue série, moyenne de ce qui est mesuré). `keyring` : seulement après une
 * reconfirmation, pour les minutes d'Apple Santé.
 */
export async function habitHistory(
  db: Queryable,
  period: HabitPeriod,
  today = localDate(),
  options: { keyring?: Keyring | null } = {},
): Promise<HabitHistoryRow[]> {
  return (await habitHistoryViews(db, today, options))[period];
}

/** Les trois périodes d'un coup (la fenêtre les rend toutes) : une seule lecture, une seule note d'audit. */
export async function habitHistoryViews(
  db: Queryable,
  today = localDate(),
  options: { keyring?: Keyring | null } = {},
): Promise<Record<HabitPeriod, HabitHistoryRow[]>> {
  const habits = await listHabits(db);
  const from = [addDays(today, -400), periodDays("annee", today)[0]!].sort()[0]!;
  const observations = await observationsSince(db, habits, from, today, options.keyring ?? null);
  const view = (period: HabitPeriod) =>
    habits.map((habit) => {
      const data = observations.get(habit.id)!;
      const stats = habitStats(habit, data, today, period);
      return {
        habit,
        cells: habitCells(habit, data, today, period),
        streak: habitStreak(habit, doneDaysOf(data), today),
        rate: stats.rate,
        stats,
      };
    });
  return { "14j": view("14j"), mois: view("mois"), annee: view("annee") };
}

/** Habitudes faites un jour donné (journal du soir). */
export async function habitsOn(db: Queryable, day: string): Promise<{ name: string; done: boolean }[]> {
  return (
    await db.query<{ name: string; done: boolean | null }>(
      `SELECT h.name, c.done FROM habits h LEFT JOIN habit_checks c ON c.habit_id = h.id AND c.day = $1
        WHERE h.archived_at IS NULL ORDER BY h.position, h.created_at`,
      [day],
    )
  ).rows.map((r) => ({ name: r.name, done: r.done === true }));
}

export const habitInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    frequency: z.enum(["daily", "weekdays", "weekly"]).default("daily"),
    weekdays: z.array(z.number().int().min(1).max(7)).max(7).default([]),
    timesPerWeek: z.number().int().min(1).max(7).nullish(),
    autoRule: autoRuleSchema.nullish(),
    /** Absent à la modification : les jours prévus restent ceux d'avant. */
    plannedWeekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
    /** Plan unique 23 : ce qu'elle mesure et sa cible. Absent à la modification : la mesure reste ; null : la retirer. */
    measure: measureSchema.nullish(),
  })
  .transform((h) => ({
    ...h,
    plannedWeekdays: h.plannedWeekdays ? [...new Set(h.plannedWeekdays)].sort((a, b) => a - b) : undefined,
    weekdays: h.frequency === "weekdays" ? [...new Set(h.weekdays)].sort((a, b) => a - b) : [],
    timesPerWeek: h.frequency === "weekly" ? (h.timesPerWeek ?? null) : null,
    autoRule: h.autoRule ?? null,
  }))
  .refine((h) => h.frequency !== "weekdays" || h.weekdays.length > 0, { message: "choisis au moins un jour", path: ["weekdays"] })
  .refine((h) => h.frequency !== "weekly" || h.timesPerWeek !== null, { message: "combien de fois par semaine ?", path: ["timesPerWeek"] });

export async function createHabit(db: Queryable, input: z.input<typeof habitInputSchema>, actor: Actor): Promise<string> {
  const data = habitInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const count = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM habits WHERE archived_at IS NULL`)).rows[0]!.n;
    if (count >= 30) throw new AppError("CONFLICT", "trente habitudes au plus");
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO habits (name, frequency, weekdays, times_per_week, auto_rule, planned_weekdays, measure, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT coalesce(max(position), 0) + 1 FROM habits)) RETURNING id`,
        [
          data.name,
          data.frequency,
          data.weekdays,
          data.timesPerWeek,
          data.autoRule ? JSON.stringify(data.autoRule) : null,
          data.plannedWeekdays ?? [],
          data.measure ? JSON.stringify(data.measure) : null,
        ],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "habit.changed", actor, payload: { habitId: id, action: "created" } });
    await audit(client, {
      actor,
      action: "journal.habit_saved",
      target: id,
      details: { created: true, automatic: Boolean(data.autoRule) },
    });
    return id;
  });
}

export async function updateHabit(db: Queryable, id: string, input: z.input<typeof habitInputSchema>, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "habitude introuvable");
  const data = habitInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE habits SET name = $2, frequency = $3, weekdays = $4, times_per_week = $5, auto_rule = $6,
              planned_weekdays = coalesce($7::smallint[], planned_weekdays),
              measure = CASE WHEN $8 THEN $9::jsonb ELSE measure END
        WHERE id = $1 AND archived_at IS NULL`,
      [
        id,
        data.name,
        data.frequency,
        data.weekdays,
        data.timesPerWeek,
        data.autoRule ? JSON.stringify(data.autoRule) : null,
        data.plannedWeekdays ?? null,
        data.measure !== undefined,
        data.measure ? JSON.stringify(data.measure) : null,
      ],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "habitude introuvable");
    await emitEvent(client, { type: "habit.changed", actor, payload: { habitId: id, action: "updated" } });
    await audit(client, {
      actor,
      action: "journal.habit_saved",
      target: id,
      details: { created: false, automatic: Boolean(data.autoRule) },
    });
  });
}

/** Habitude arrêtée : elle quitte le tableau, ses coches restent (séries et souvenirs). */
export async function archiveHabit(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "habitude introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE habits SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "habitude introuvable");
    await emitEvent(client, { type: "habit.changed", actor, payload: { habitId: id, action: "archived" } });
    await audit(client, { actor, action: "journal.habit_archived", target: id });
  });
}

/** Monte ou descend une habitude d'un cran. */
export async function moveHabit(db: Queryable, id: string, direction: "up" | "down", actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const habits = await listHabits(client);
    const index = habits.findIndex((h) => h.id === id);
    if (index < 0) throw new AppError("NOT_FOUND", "habitude introuvable");
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= habits.length) return;
    const order = habits.map((h) => h.id);
    [order[index], order[target]] = [order[target]!, order[index]!];
    for (const [i, habitId] of order.entries()) await client.query(`UPDATE habits SET position = $2 WHERE id = $1`, [habitId, i + 1]);
    await emitEvent(client, { type: "habit.changed", actor, payload: { habitId: id, action: "updated" } });
  });
}

/** On peut cocher ou corriger les 60 derniers jours, pas l'avenir. */
export const HABIT_EDIT_DAYS = 60;

export const habitCheckSchema = z.object({
  day: z.string().refine(isLocalDate, "date invalide"),
  done: z.boolean(),
});

export async function checkHabit(
  db: Queryable,
  id: string,
  input: z.input<typeof habitCheckSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "habitude introuvable");
  const data = habitCheckSchema.parse(input);
  if (data.day > today || data.day < addDays(today, -HABIT_EDIT_DAYS)) {
    throw new AppError("INVALID_INPUT", `on coche aujourd'hui ou l'un des ${HABIT_EDIT_DAYS} derniers jours`);
  }
  await withTransaction(db, async (client) => {
    const exists = (await client.query(`SELECT 1 FROM habits WHERE id = $1 AND archived_at IS NULL`, [id])).rowCount;
    if (!exists) throw new AppError("NOT_FOUND", "habitude introuvable");
    await client.query(
      `INSERT INTO habit_checks (habit_id, day, done, source, updated_at) VALUES ($1, $2, $3, 'alex', now())
       ON CONFLICT (habit_id, day) DO UPDATE SET done = EXCLUDED.done, source = 'alex', updated_at = now()`,
      [id, data.day, data.done],
    );
    await emitEvent(client, { type: "habit.checked", actor, payload: { habitId: id, done: data.done, source: "alex" } });
  });
}

export const habitMeasureInputSchema = z.union([
  z.object({ day: z.string().refine(isLocalDate, "date invalide"), value: z.number().min(0).max(10000).nullable() }),
  /** L'heure du dernier écran, rangée sur la soirée `day` : « 00:15 » est la nuit suivante. */
  z.object({
    day: z.string().refine(isLocalDate, "date invalide"),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure au format HH:MM"),
  }),
]);

/**
 * Note la mesure d'un jour (plan unique 23) : des pages, des minutes, ou l'heure du dernier écran.
 * `value: null` efface ce qui était noté (le jour redevient « mesure absente »). Pas l'avenir, ni au-delà
 * des 60 derniers jours ; jamais pour des minutes lues dans Apple Santé (une seule source).
 */
export async function setHabitMeasure(
  db: Queryable,
  id: string,
  input: z.input<typeof habitMeasureInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<{ value: number | null }> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "habitude introuvable");
  const data = habitMeasureInputSchema.parse(input);
  if (data.day > today || data.day < addDays(today, -HABIT_EDIT_DAYS)) {
    throw new AppError("INVALID_INPUT", `on note aujourd'hui ou l'un des ${HABIT_EDIT_DAYS} derniers jours`);
  }
  return withTransaction(db, async (client) => {
    const habit = (await listHabits(client)).find((h) => h.id === id);
    if (!habit) throw new AppError("NOT_FOUND", "habitude introuvable");
    if (!habit.measure) throw new AppError("INVALID_INPUT", "cette habitude ne se mesure pas : elle se coche");
    if (habit.measure.kind === "minutes" && habit.measure.source === "apple_sante") {
      throw new AppError("INVALID_INPUT", "ces minutes viennent d'Apple Santé : elles ne se notent pas à la main");
    }
    // Effacer (`value: null`) vaut pour toutes les mesures ; noter demande une heure pour le dernier écran, un nombre sinon.
    const wrongShape = "time" in data ? habit.measure.kind !== "bedtime" : data.value !== null && habit.measure.kind === "bedtime";
    if (wrongShape) {
      throw new AppError("INVALID_INPUT", habit.measure.kind === "bedtime" ? "donne une heure (HH:MM)" : "donne un nombre");
    }
    const value = "time" in data ? bedtimeValue(data.time) : data.value;
    if (value === null) await client.query(`DELETE FROM habit_measures WHERE habit_id = $1 AND day = $2`, [id, data.day]);
    else
      await client.query(
        `INSERT INTO habit_measures (habit_id, day, value) VALUES ($1, $2, $3)
         ON CONFLICT (habit_id, day) DO UPDATE SET value = EXCLUDED.value, source = 'alex', updated_at = now()`,
        [id, data.day, value],
      );
    // Jamais la valeur dans l'événement : seulement qu'une mesure a été notée (ou effacée).
    await emitEvent(client, { type: "habit.measured", actor, payload: { habitId: id, cleared: value === null } });
    return { value };
  });
}

/**
 * Coche seule les habitudes dont la règle est remplie ce jour-là (règle
 * « Habitudes cochées seules »). Ne touche jamais une habitude déjà cochée
 * ou décochée ce jour-là. Retourne le nombre de coches posées.
 */
export async function autoCheckHabits(db: Queryable, day: string, facts: DayFacts, actor: Actor): Promise<number> {
  return withTransaction(db, async (client) => {
    const habits = (await listHabits(client)).filter((h) => h.autoRule && isScheduledOn(h, day));
    let checked = 0;
    for (const habit of habits) {
      if (!autoRuleMet(habit.autoRule!, facts)) continue;
      const inserted = await client.query(
        `INSERT INTO habit_checks (habit_id, day, done, source) VALUES ($1, $2, true, 'auto') ON CONFLICT (habit_id, day) DO NOTHING`,
        [habit.id, day],
      );
      if (!inserted.rowCount) continue;
      await emitEvent(client, { type: "habit.checked", actor, payload: { habitId: habit.id, done: true, source: "auto" } });
      checked++;
    }
    return checked;
  });
}

// ── Import du Habits Tracker de Notion (scripts/import-notion.ts --habitudes) ──

/** Habitude importée, repérée par son identifiant Notion ; existante, elle n'est pas modifiée. */
export async function upsertImportedHabit(
  db: Queryable,
  input: { externalId: string; name: string },
): Promise<{ id: string; created: boolean }> {
  const existing = (await db.query<{ id: string }>(`SELECT id FROM habits WHERE external_id = $1`, [input.externalId])).rows[0];
  if (existing) return { id: existing.id, created: false };
  const id = (
    await db.query<{ id: string }>(
      `INSERT INTO habits (name, source, external_id, position)
       VALUES ($1, 'notion', $2, (SELECT coalesce(max(position), 0) + 1 FROM habits)) RETURNING id`,
      [input.name.trim().slice(0, 80) || "Habitude", input.externalId],
    )
  ).rows[0]!.id;
  return { id, created: true };
}

/** Coches importées : n'écrase jamais une coche déjà présente dans SYLAS. Retourne le nombre ajouté. */
export async function importHabitChecks(db: Queryable, habitId: string, days: readonly string[]): Promise<number> {
  if (!days.length) return 0;
  const result = await db.query(
    `INSERT INTO habit_checks (habit_id, day, done, source)
     SELECT $1, d::date, true, 'notion' FROM unnest($2::text[]) AS d
     ON CONFLICT (habit_id, day) DO NOTHING`,
    [habitId, [...new Set(days)]],
  );
  return result.rowCount ?? 0;
}
