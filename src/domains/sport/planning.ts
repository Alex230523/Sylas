import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { addDays, daysBetween, isLocalDate, localDate, localTime, zonedTimeToInstant } from "../../lib/time";
import { createLocalEvent, deleteLocalEvent, updateLocalEvent } from "../calendar/events";
import { setEventContext } from "../calendar/event-links";
import { SPORT_IDS, SPORTS, type Sport } from "./format";
import { getRunTemplate } from "./run-templates";
import { agendaTitle, PLAN_SECTION_IDS, suggestedMinutes, type PlanSection, type RunKind } from "./running";
import { confirmWorkout, insertWorkout, type Workout } from "./workouts";

/**
 * Séances planifiées dans l'agenda (plan unique 42). Une séance prévue est
 * une séance « planned » reliée à son rendez-vous par le lien « Planifiée
 * dans » / « Créneau de » (relation `planned_in`), le même que pour une tâche
 * glissée dans un créneau : la fiche de la séance montre son rendez-vous, la
 * fiche du rendez-vous montre sa séance.
 *
 * Le rendez-vous est la vérité pour l'heure : le déplacer (dans SYLAS ou dans
 * Apple Calendar) déplace la séance attendue ; le supprimer l'annule. Ce qui
 * part vers Apple Calendar se limite à un titre générique (« Course —
 * fractionné »), sans note : ni séance type, ni exercice, ni charge.
 */

const SECTION_SPORT: Record<Exclude<PlanSection, "autres">, Sport> = {
  salle: "strength",
  course: "running",
  calisthenie: "calisthenics",
  trek: "hiking",
};

export const planSessionSchema = z
  .object({
    section: z.enum(PLAN_SECTION_IDS),
    routineId: z.uuid().nullish(),
    runTemplateId: z.uuid().nullish(),
    /** Pour « Autres » : le sport de la séance libre. */
    sport: z.enum(SPORT_IDS).nullish(),
    date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ"),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM"),
    durationMinutes: z.number().int().min(10).max(720).nullish(),
    calendarId: z.uuid().nullish(),
    /** Répéter chaque semaine : nombre de séances, celle-ci comprise. */
    weeks: z.number().int().min(1).max(12).default(1),
  })
  .refine((p) => !p.routineId || p.section === "salle", { message: "une séance type se planifie en Salle", path: ["routineId"] })
  .refine((p) => !p.runTemplateId || p.section === "course", {
    message: "un modèle de sortie se planifie en Course",
    path: ["runTemplateId"],
  })
  .refine((p) => p.section !== "autres" || p.sport, { message: "choisis le sport de la séance", path: ["sport"] });

export type PlannedSession = {
  workoutId: string;
  eventId: string | null;
  section: PlanSection;
  sport: Sport;
  name: string;
  routineId: string | null;
  runTemplateId: string | null;
  seriesId: string | null;
  start: Date;
  end: Date | null;
  /** « annulée » : son rendez-vous a été supprimé, dans SYLAS ou dans Apple Calendar. */
  state: "upcoming" | "missed" | "cancelled";
};

export function sectionOfPlanned(p: { sport: Sport; routineId: string | null; runTemplateId: string | null }): PlanSection {
  if (!p.routineId && p.sport === "calisthenics") return "calisthenie";
  if (p.routineId || p.sport === "strength" || p.sport === "hiit") return "salle";
  if (p.runTemplateId || p.sport === "running") return "course";
  if (p.sport === "hiking") return "trek";
  return "autres";
}

async function hasSportContext(db: Queryable): Promise<boolean> {
  return Boolean((await db.query(`SELECT 1 FROM contexts WHERE id = 'sport' AND archived_at IS NULL`)).rowCount);
}

/** Planifie une séance (et, si demandé, la même chaque semaine) : un rendez-vous et une séance prévue par date. */
export async function planSession(
  db: Queryable,
  input: z.input<typeof planSessionSchema>,
  actor: Actor,
): Promise<{ sessions: { workoutId: string; eventId: string; date: string }[]; seriesId: string | null }> {
  const data = planSessionSchema.parse(input);
  return withTransaction(db, async (client) => {
    let name: string;
    let runKind: RunKind | null = null;
    let minutes = data.durationMinutes ?? null;
    const sport: Sport = data.section === "autres" ? data.sport! : SECTION_SPORT[data.section];
    if (data.routineId) {
      const routine = (
        await client.query<{ name: string }>(`SELECT name FROM sport_routines WHERE id = $1 AND archived_at IS NULL`, [data.routineId])
      ).rows[0];
      if (!routine) throw new AppError("INVALID_INPUT", "séance type inconnue");
      name = routine.name;
    } else if (data.runTemplateId) {
      const template = await getRunTemplate(client, data.runTemplateId);
      if (!template) throw new AppError("INVALID_INPUT", "modèle de sortie inconnu");
      name = template.name;
      runKind = template.kind;
      minutes ??= suggestedMinutes(template.blocks);
    } else {
      name = SPORTS[sport].label;
    }
    minutes ??= 60;
    const seriesId = data.weeks > 1 ? randomUUID() : null;
    const sportContext = await hasSportContext(client);
    const sessions: { workoutId: string; eventId: string; date: string }[] = [];
    for (let week = 0; week < data.weeks; week++) {
      const date = addDays(data.date, week * 7);
      const event = await createLocalEvent(
        client,
        {
          calendarId: data.calendarId,
          contextId: sportContext ? "sport" : null,
          title: agendaTitle(data.section, runKind),
          notes: null,
          startDate: date,
          startTime: data.time,
          durationMinutes: minutes,
        },
        actor,
      );
      if (sportContext) await setEventContext(client, event.id, { contextId: "sport" }, actor);
      const workoutId = await insertWorkout(
        client,
        {
          sport,
          activityName: name,
          source: "manual",
          status: "planned",
          startedAt: zonedTimeToInstant(date, data.time),
          routineId: data.routineId ?? null,
          runTemplateId: data.runTemplateId ?? null,
          planSeriesId: seriesId,
        },
        actor,
      );
      await linkItems(client, { fromItemId: workoutId, toItemId: event.id, relation: "planned_in" }, actor);
      sessions.push({ workoutId, eventId: event.id, date });
    }
    await audit(client, { actor, action: "sport.session_planned", details: { sessions: sessions.length, section: data.section } });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "session", verb: "created" } });
    return { sessions, seriesId };
  });
}

/** Les séances prévues d'une période, à l'heure de leur rendez-vous. */
export async function listPlannedSessions(
  db: Queryable,
  options: { from?: string; to?: string; includeCancelled?: boolean; now?: Date } = {},
): Promise<PlannedSession[]> {
  const now = options.now ?? new Date();
  const rows = (
    await db.query<{
      item_id: string;
      sport: Sport;
      activity_name: string;
      routine_id: string | null;
      run_template_id: string | null;
      plan_series_id: string | null;
      started_at: Date;
      event_id: string | null;
      starts_at: Date | null;
      ends_at: Date | null;
      live: boolean | null;
    }>(
      `SELECT w.item_id, w.sport, w.activity_name, w.routine_id, w.run_template_id, w.plan_series_id, w.started_at,
              e.item_id AS event_id, e.starts_at, e.ends_at, (ei.archived_at IS NULL AND e.sync_state <> 'pending_delete') AS live
         FROM workouts w
         JOIN items i ON i.id = w.item_id
         LEFT JOIN item_links l ON l.from_item_id = w.item_id AND l.relation = 'planned_in'
         LEFT JOIN calendar_events e ON e.item_id = l.to_item_id
         LEFT JOIN items ei ON ei.id = e.item_id
        WHERE w.status = 'planned' AND i.archived_at IS NULL`,
    )
  ).rows;
  return rows
    .map((r): PlannedSession => {
      const start = r.starts_at ?? r.started_at;
      const cancelled = !r.event_id || !r.live;
      return {
        workoutId: r.item_id,
        eventId: r.event_id,
        section: sectionOfPlanned({ sport: r.sport, routineId: r.routine_id, runTemplateId: r.run_template_id }),
        sport: r.sport,
        name: r.activity_name,
        routineId: r.routine_id,
        runTemplateId: r.run_template_id,
        seriesId: r.plan_series_id,
        start,
        end: r.ends_at,
        state: cancelled ? "cancelled" : (r.ends_at ?? start) < now ? "missed" : "upcoming",
      };
    })
    .filter(
      (p) =>
        (options.includeCancelled || p.state !== "cancelled") &&
        (!options.from || localDate(p.start) >= options.from) &&
        (!options.to || localDate(p.start) <= options.to),
    )
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** La séance prévue d'un rendez-vous, vue depuis l'agenda (même lien, dans l'autre sens). */
export async function plannedSessionOfEvent(db: Queryable, eventId: string): Promise<PlannedSession | null> {
  if (!z.uuid().safeParse(eventId).success) return null;
  const id = (
    await db.query<{ from_item_id: string }>(
      `SELECT l.from_item_id FROM item_links l JOIN workouts w ON w.item_id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'planned_in' LIMIT 1`,
      [eventId],
    )
  ).rows[0]?.from_item_id;
  if (!id) return null;
  return (await listPlannedSessions(db, { includeCancelled: true })).find((p) => p.workoutId === id) ?? null;
}

/** Le rendez-vous d'une séance (prévue ou faite depuis), pour la fiche de la séance. */
export async function eventOfSession(db: Queryable, workoutId: string): Promise<{ id: string; start: Date; live: boolean } | null> {
  const row = (
    await db.query<{ id: string; starts_at: Date; live: boolean }>(
      `SELECT e.item_id AS id, e.starts_at, (ei.archived_at IS NULL AND e.sync_state <> 'pending_delete') AS live
         FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id JOIN items ei ON ei.id = e.item_id
        WHERE l.from_item_id = $1 AND l.relation = 'planned_in' LIMIT 1`,
      [workoutId],
    )
  ).rows[0];
  return row ? { id: row.id, start: row.starts_at, live: row.live } : null;
}

export const cancelPlannedSchema = z.object({ scope: z.enum(["one", "following"]).default("one") });

/**
 * Annule une séance prévue (ou elle et la suite de sa série) : son rendez-vous
 * est supprimé (dans SYLAS tout de suite, puis dans Apple Calendar) et la
 * séance prévue retirée. Une séance déjà faite de la série n'est pas touchée.
 */
export async function cancelPlannedSession(
  db: Queryable,
  workoutId: string,
  input: z.input<typeof cancelPlannedSchema>,
  actor: Actor,
): Promise<{ cancelled: number }> {
  const { scope } = cancelPlannedSchema.parse(input);
  return withTransaction(db, async (client) => {
    const all = await listPlannedSessions(client, { includeCancelled: true });
    const target = all.find((p) => p.workoutId === workoutId);
    if (!target) throw new AppError("NOT_FOUND", "séance prévue introuvable");
    const chosen =
      scope === "following" && target.seriesId ? all.filter((p) => p.seriesId === target.seriesId && p.start >= target.start) : [target];
    for (const p of chosen) {
      if (p.eventId && p.state !== "cancelled") await deleteLocalEvent(client, p.eventId, actor);
      await archiveItem(client, p.workoutId, actor);
    }
    await audit(client, { actor, action: "sport.session_cancelled", details: { sessions: chosen.length, scope } });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "session", verb: "cancelled" } });
    return { cancelled: chosen.length };
  });
}

/**
 * « C'est fait » sur une séance prévue, sans montre : elle devient faite à
 * l'heure de son rendez-vous. Avec la montre, l'import d'Apple Santé la
 * rapproche seul (`workouts.ts`, `plannedFor`).
 */
export async function completePlannedSession(
  db: Queryable,
  workoutId: string,
  input: { durationMinutes?: number | null },
  actor: Actor,
): Promise<Workout> {
  return withTransaction(db, async (client) => {
    const session = (await listPlannedSessions(client, { includeCancelled: true })).find((p) => p.workoutId === workoutId);
    if (!session) throw new AppError("NOT_FOUND", "séance prévue introuvable");
    if (session.state === "cancelled") throw new AppError("CONFLICT", "cette séance a été annulée dans l'agenda");
    if (!plannedIsDue(session.start)) throw new AppError("CONFLICT", "cette séance n'a pas encore eu lieu");
    // Passée par « à confirmer » : même chemin que la confirmation d'une arrivée à la salle.
    await client.query(`UPDATE workouts SET status = 'pending', started_at = $2 WHERE item_id = $1`, [workoutId, session.start]);
    return confirmWorkout(
      client,
      workoutId,
      {
        durationMinutes:
          input.durationMinutes ?? (session.end ? Math.round((session.end.getTime() - session.start.getTime()) / 60_000) : null),
      },
      actor,
    );
  });
}

export const shiftPlannedSchema = z.object({ date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ") });
/** Jusqu'où une séance se décale d'un geste ; plus loin, c'est une nouvelle planification. */
export const SHIFT_MAX_DAYS = 60;

/**
 * Décale une séance prévue à un autre jour, à la même heure et pour la même durée (refonte du 30/12/2026 :
 * « décaler plutôt qu'alléger »). Son rendez-vous suit, dans SYLAS puis dans Apple Calendar. Le reste de
 * sa série ne bouge pas.
 */
export async function shiftPlannedSession(
  db: Queryable,
  workoutId: string,
  input: z.input<typeof shiftPlannedSchema>,
  actor: Actor,
  now = new Date(),
): Promise<{ date: string }> {
  const { date } = shiftPlannedSchema.parse(input);
  const today = localDate(now);
  if (date < today) throw new AppError("INVALID_INPUT", "une séance se décale à aujourd'hui ou plus tard");
  if (date > addDays(today, SHIFT_MAX_DAYS)) throw new AppError("INVALID_INPUT", `une séance se décale de ${SHIFT_MAX_DAYS} jours au plus`);
  return withTransaction(db, async (client) => {
    const session = (await listPlannedSessions(client, { includeCancelled: true, now })).find((p) => p.workoutId === workoutId);
    if (!session) throw new AppError("NOT_FOUND", "séance prévue introuvable");
    if (session.state === "cancelled" || !session.eventId) throw new AppError("CONFLICT", "cette séance a été annulée dans l'agenda");
    if (localDate(session.start) === date) return { date };
    const time = localTime(session.start);
    const start = zonedTimeToInstant(date, time);
    const end = new Date(start.getTime() + ((session.end ?? session.start).getTime() - session.start.getTime() || 60 * 60_000));
    await updateLocalEvent(
      client,
      session.eventId,
      { startDate: date, startTime: time, endDate: localDate(end), endTime: localTime(end) },
      actor,
      now,
    );
    await client.query(`UPDATE workouts SET started_at = $2 WHERE item_id = $1`, [workoutId, start]);
    await audit(client, { actor, action: "sport.session_moved", details: { days: daysBetween(localDate(session.start), date) } });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "session", verb: "moved" } });
    return { date };
  });
}

/** « C'est fait » s'ouvre à partir d'une heure avant le rendez-vous, jamais pour une séance à venir. */
export function plannedIsDue(start: Date, now = new Date()): boolean {
  return start.getTime() <= now.getTime() + 60 * 60_000;
}

/** Les séances prévues des 14 prochains jours (et celles d'hier pas encore faites), pour l'écran Sport. */
export async function upcomingPlanned(db: Queryable, today = localDate()): Promise<PlannedSession[]> {
  return listPlannedSessions(db, { from: addDays(today, -1), to: addDays(today, 14) });
}
