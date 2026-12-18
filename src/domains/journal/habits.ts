import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { addDays, isLocalDate, localDate, weekdayOf } from "../../lib/time";
import {
  autoRuleMet,
  autoRuleSchema,
  completionRate,
  habitCells,
  habitStreak,
  isScheduledOn,
  weekCount,
  type AutoRule,
  type DayFacts,
  type HabitCell,
  type HabitFrequency,
  type HabitPeriod,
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
  };
}

export async function listHabits(db: Queryable): Promise<Habit[]> {
  return (
    await db.query<Row>(
      `SELECT id, name, position, frequency, weekdays, times_per_week, auto_rule, source, planned_weekdays
         FROM habits WHERE archived_at IS NULL ORDER BY position, created_at`,
    )
  ).rows.map(toHabit);
}

/** Jours cochés (faits) de chaque habitude depuis `from`. */
async function doneDaysSince(db: Queryable, from: string): Promise<Map<string, Set<string>>> {
  const rows = (
    await db.query<{ habit_id: string; day: string }>(`SELECT habit_id, day::text AS day FROM habit_checks WHERE done AND day >= $1`, [
      from,
    ])
  ).rows;
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = out.get(r.habit_id) ?? new Set<string>();
    set.add(r.day);
    out.set(r.habit_id, set);
  }
  return out;
}

/** Le tableau du jour : chaque habitude, son état, sa série, sa réussite sur 30 jours. */
export async function habitBoard(db: Queryable, today = localDate()): Promise<HabitDay[]> {
  const habits = await listHabits(db);
  const done = await doneDaysSince(db, addDays(today, -400));
  const todayChecks = await db.query<{ habit_id: string; done: boolean; source: string }>(
    `SELECT habit_id, done, source FROM habit_checks WHERE day = $1`,
    [today],
  );
  const checks = new Map(todayChecks.rows.map((r) => [r.habit_id, r]));
  return habits.map((habit) => {
    const days = done.get(habit.id) ?? new Set<string>();
    const check = checks.get(habit.id);
    return {
      habit,
      state: check ? (check.done ? "done" : "undone") : "none",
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
    };
  });
}

/** L'historique des habitudes sur une période (fenêtre « Historique » de la page Aujourd'hui, lot 14B). */
export async function habitHistory(
  db: Queryable,
  period: HabitPeriod,
  today = localDate(),
): Promise<{ habit: Habit; cells: HabitCell[]; streak: HabitDay["streak"]; rate: number | null }[]> {
  const habits = await listHabits(db);
  const done = await doneDaysSince(db, addDays(today, -400));
  const days = period === "14j" ? 14 : period === "mois" ? 30 : 365;
  return habits.map((habit) => {
    const doneDays = done.get(habit.id) ?? new Set<string>();
    return {
      habit,
      cells: habitCells(habit, doneDays, today, period),
      streak: habitStreak(habit, doneDays, today),
      rate: completionRate(habit, doneDays, today, days),
    };
  });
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
        `INSERT INTO habits (name, frequency, weekdays, times_per_week, auto_rule, planned_weekdays, position)
         VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(position), 0) + 1 FROM habits)) RETURNING id`,
        [
          data.name,
          data.frequency,
          data.weekdays,
          data.timesPerWeek,
          data.autoRule ? JSON.stringify(data.autoRule) : null,
          data.plannedWeekdays ?? [],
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
              planned_weekdays = coalesce($7::smallint[], planned_weekdays)
        WHERE id = $1 AND archived_at IS NULL`,
      [
        id,
        data.name,
        data.frequency,
        data.weekdays,
        data.timesPerWeek,
        data.autoRule ? JSON.stringify(data.autoRule) : null,
        data.plannedWeekdays ?? null,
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
