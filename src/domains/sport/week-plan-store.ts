import type { Queryable } from "../../lib/db";
import { addDays, localDate, localTime, startOfWeek } from "../../lib/time";
import { getCalendarEvent } from "../calendar/events";
import { formatPrescription } from "./exercises";
import { listRoutines } from "./plan";
import { listPlannedSessions, sectionOfPlanned, type PlannedSession } from "./planning";
import { getReadiness } from "./readiness-store";
import type { ReadinessLevel } from "./readiness";
import { listRunTemplates } from "./run-templates";
import { formatBlock, type RunKind } from "./running";
import { buildWeek, weekAdvice, type WeekAdvice, type WeekEntry, type WeekView } from "./week-plan";
import { listWorkouts, type Workout } from "./workouts";

/** Sorties qui comptent comme une séance dure. */
const HARD_RUNS: readonly RunKind[] = ["intervals", "tempo", "long"];

/** Toutes les séances (faites, à confirmer, prévues, manquées) entre deux jours, sous une même forme. */
async function entriesBetween(db: Queryable, from: string, to: string, now: Date): Promise<WeekEntry[]> {
  const [planned, workouts, templates] = await Promise.all([
    listPlannedSessions(db, { from, to, now }),
    listWorkouts(db, { from, to, limit: 400 }),
    listRunTemplates(db),
  ]);
  const kinds = new Map(templates.map((t) => [t.id, t.kind]));
  const hard = (section: string, templateId: string | null, snapshot: RunKind | null) => {
    if (section === "salle") return true;
    const kind = snapshot ?? (templateId ? kinds.get(templateId) : undefined);
    return section === "course" && !!kind && HARD_RUNS.includes(kind);
  };
  const fromPlanned = (p: PlannedSession): WeekEntry => ({
    id: p.workoutId,
    state: p.state === "missed" ? "missed" : "planned",
    section: p.section,
    name: p.name,
    day: localDate(p.start),
    time: localTime(p.start),
    minutes: p.end ? Math.round((p.end.getTime() - p.start.getTime()) / 60_000) : null,
    hard: hard(p.section, p.runTemplateId, null),
  });
  const fromWorkout = (w: Workout): WeekEntry => {
    const section = sectionOfPlanned({ sport: w.sport, routineId: w.routineId, runTemplateId: w.runTemplateId });
    return {
      id: w.id,
      state: w.status === "pending" ? "pending" : "done",
      section,
      name: w.routineName ?? w.runSnapshot?.name ?? w.title,
      day: localDate(w.startedAt),
      time: localTime(w.startedAt),
      minutes: w.durationSeconds ? Math.round(w.durationSeconds / 60) : null,
      hard: hard(section, w.runTemplateId, w.runSnapshot?.kind ?? null),
    };
  };
  return [...planned.map(fromPlanned), ...workouts.map(fromWorkout)];
}

export type WeekPlan = { week: WeekView; advice: WeekAdvice[]; readiness: ReadinessLevel | null; thisWeek: boolean };

/**
 * La semaine demandée, jour par jour, et les conseils du moment. Les conseils partent toujours
 * d'aujourd'hui (six jours avant, sept après), quelle que soit la semaine affichée.
 */
export async function loadWeekPlan(db: Queryable, weekStart: string, today = localDate(), now = new Date()): Promise<WeekPlan> {
  const from = weekStart < addDays(today, -6) ? weekStart : addDays(today, -6);
  const to = addDays(weekStart, 6) > addDays(today, 7) ? addDays(weekStart, 6) : addDays(today, 7);
  const [entries, stored] = await Promise.all([entriesBetween(db, from, to, now), getReadiness(db, today)]);
  const readiness = stored?.level ?? null;
  return {
    week: buildWeek(weekStart, entries, today),
    advice: weekAdvice({ entries: entries.filter((e) => e.day >= addDays(today, -6) && e.day <= addDays(today, 7)), today, readiness }),
    readiness,
    thisWeek: weekStart === startOfWeek(today),
  };
}

export type PlannedSheet = {
  session: PlannedSession;
  event: { id: string; title: string; calendarName: string; location: string | null; start: Date; end: Date } | null;
  minutes: number | null;
  /** Au programme : les exercices de la séance type, ou les blocs du modèle de sortie. */
  program: { name: string; detail: string }[];
  /** Les autres séances du même jour. */
  sameDay: WeekEntry[];
  /** La dernière fois que cette séance type ou ce modèle a été fait. */
  last: { id: string; day: string; minutes: number | null } | null;
  /** Jours libres des sept prochains jours, pour la décaler d'un geste. */
  freeDays: string[];
};

/** Tout ce que la fenêtre d'une séance prévue montre : son rendez-vous, son programme, ce qui l'entoure. */
export async function loadPlannedSheet(db: Queryable, workoutId: string, now = new Date()): Promise<PlannedSheet | null> {
  const session = (await listPlannedSessions(db, { includeCancelled: true, now })).find((p) => p.workoutId === workoutId);
  if (!session) return null;
  const today = localDate(now);
  const day = localDate(session.start);
  const [event, routines, templates, around, lastRow] = await Promise.all([
    session.eventId && session.state !== "cancelled" ? getCalendarEvent(db, session.eventId) : undefined,
    session.routineId ? listRoutines(db) : [],
    session.runTemplateId ? listRunTemplates(db) : [],
    entriesBetween(db, day < today ? day : today, addDays(day > today ? day : today, 7), now),
    db.query<{ item_id: string; started_at: Date; duration_seconds: number | null }>(
      `SELECT w.item_id, w.started_at, w.duration_seconds FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE i.archived_at IS NULL AND w.status = 'done'
          AND (($1::uuid IS NOT NULL AND w.routine_id = $1) OR ($2::uuid IS NOT NULL AND w.run_template_id = $2))
        ORDER BY w.started_at DESC LIMIT 1`,
      [session.routineId, session.runTemplateId],
    ),
  ]);
  const routine = routines.find((r) => r.id === session.routineId);
  const template = templates.find((t) => t.id === session.runTemplateId);
  const busy = new Set(around.filter((e) => e.state !== "missed").map((e) => e.day));
  const last = lastRow.rows[0];
  return {
    session,
    event: event
      ? { id: event.id, title: event.title, calendarName: event.calendarName, location: event.location, start: event.start, end: event.end }
      : null,
    minutes: session.end ? Math.round((session.end.getTime() - session.start.getTime()) / 60_000) : null,
    program: routine
      ? routine.exercises.map((e) => ({ name: e.variant ? `${e.name} (${e.variant})` : e.name, detail: formatPrescription(e) }))
      : template
        ? template.blocks.map((b) => ({ name: formatBlock(b), detail: "" }))
        : [],
    sameDay: around.filter((e) => e.day === day && e.id !== workoutId),
    last: last
      ? {
          id: last.item_id,
          day: localDate(last.started_at),
          minutes: last.duration_seconds ? Math.round(last.duration_seconds / 60) : null,
        }
      : null,
    freeDays: Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).filter((d) => !busy.has(d) && d !== day),
  };
}
