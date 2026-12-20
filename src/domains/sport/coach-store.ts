import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { addDays, isLocalDate, localDate, localTime, startOfLocalDay, startOfWeek, zonedTimeToInstant } from "../../lib/time";
import { aiReservedEur, aiSpentEur, effectiveAiCapEur, fixedCostsEur, readBudgetSettings } from "../../ai/budget";
import { getAiSettings } from "../../ai/settings";
import { busyBetween } from "../calendar/events";
import { dayLabel, proposeWeek, type CoachSection, type WeekProposal } from "./coach";
import { listGoals } from "./goals";
import { sectionOf } from "./overview";
import { getSportSettings, listRoutines } from "./plan";
import { listPlannedSessions, planSession } from "./planning";
import { orderRoutines } from "./rotation";
import { listRunTemplates } from "./run-templates";
import { suggestedMinutes } from "./running";
import { lastDoneRoutineId, workoutFacts } from "./workouts";

/**
 * Conseils facultatifs (plan unique 44) : lit ce dont les règles locales
 * ont besoin, rend la proposition, et inscrit dans l'agenda ce qu'Alex a
 * vérifié. Ne lit JAMAIS le cache de Strava (`strava_activities`) ni une
 * mesure de santé : seulement les séances, les objectifs, les séances
 * autorisées et l'occupation de l'agenda.
 */

/**
 * Où en est l'IA pour ces conseils. Toujours « local » : aucune voie IA n'est
 * conforme (le sport et la santé ne partent chez aucun fournisseur, ADR 0024
 * et 0028 ; Strava ne nourrit jamais une IA). Le reste ne sert qu'à le dire
 * honnêtement : une IA réglée ailleurs, ou un budget épuisé, ne changent rien
 * ici, et aucun appel n'est fait.
 */
export type CoachAiStatus = { mode: "local"; aiConfigured: boolean; budget: "available" | "exhausted" | "unknown" };

export async function coachAiStatus(db: Queryable, now = new Date()): Promise<CoachAiStatus> {
  const aiConfigured = (await getAiSettings(db).catch(() => null))?.keySource != null;
  let budget: CoachAiStatus["budget"] = "unknown";
  try {
    const settings = await readBudgetSettings(db);
    const cap = effectiveAiCapEur(settings, await fixedCostsEur(db));
    const used = (await aiSpentEur(db, now)) + (await aiReservedEur(db));
    budget = used >= cap ? "exhausted" : "available";
  } catch {
    budget = "unknown";
  }
  return { mode: "local", aiConfigured, budget };
}

export type CoachView =
  { enabled: false; weekStart: string } | { enabled: true; weekStart: string; proposal: WeekProposal; ai: CoachAiStatus };

export async function weekProposal(
  db: Queryable,
  options: { weekStart?: string; today?: string; now?: Date; allowed?: Partial<Record<CoachSection, boolean>> } = {},
): Promise<CoachView> {
  const now = options.now ?? new Date();
  const today = options.today ?? localDate(now);
  const weekStart = startOfWeek(options.weekStart && isLocalDate(options.weekStart) ? options.weekStart : today);
  const settings = await getSportSettings(db);
  if (!settings.coachEnabled) return { enabled: false, weekStart };
  const weekEnd = addDays(weekStart, 6);

  const history = await workoutFacts(db, { from: addDays(weekStart, -28), to: weekEnd });
  const planned = (await listPlannedSessions(db, { from: weekStart, to: weekEnd, now })).filter((p) => p.state === "upcoming");
  // La rotation reprend après la dernière séance faite, et saute celles déjà prévues cette semaine.
  const routines = orderRoutines(await listRoutines(db));
  const lastDone = await lastDoneRoutineId(db);
  const plannedLifts = planned.filter((p) => p.routineId).length;
  const startIndex = routines.length
    ? ((lastDone ? routines.findIndex((r) => r.id === lastDone) + 1 : 0) + plannedLifts) % routines.length
    : 0;
  const rotation = routines.map((_, i) => routines[(startIndex + i) % routines.length]!).map((r) => ({ id: r.id, name: r.name }));

  const starts = (
    await db.query<{ started_at: Date; sport: string; gym: boolean }>(
      `SELECT w.started_at, w.sport, (w.source = 'basic_fit' OR w.routine_id IS NOT NULL) AS gym
         FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE w.status = 'done' AND i.archived_at IS NULL AND w.started_at >= $1 AND w.started_at < $2`,
      [startOfLocalDay(addDays(weekStart, -56)), startOfLocalDay(weekStart)],
    )
  ).rows.flatMap((r) => {
    const section = sectionOf({ sport: r.sport as never, gym: r.gym });
    return section === "salle" || section === "course" ? [{ section: section as CoachSection, time: localTime(r.started_at) }] : [];
  });

  const goals = (await listGoals(db, today, history)).filter((g) => g.status === "active");
  const busy = await busyBetween(db, startOfLocalDay(weekStart), startOfLocalDay(addDays(weekEnd, 1)));
  const proposal = proposeWeek({
    weekStart,
    today,
    now,
    trainingWeekdays: settings.trainingWeekdays,
    routines: rotation,
    runTemplates: (await listRunTemplates(db)).map((t) => ({ id: t.id, name: t.name, kind: t.kind, minutes: suggestedMinutes(t.blocks) })),
    goals: goals.map((g) => ({
      id: g.id,
      title: g.title,
      kind: g.kind,
      sport: g.sport,
      raceOn: g.raceOn,
      raceDistanceM: g.raceDistanceM,
      eventName: g.eventName,
      behind: g.progress?.state === "behind",
    })),
    history,
    startTimes: starts,
    planned: planned.map((p) => ({ date: localDate(p.start), section: p.section })),
    busy: busy.timed.map((b) => ({ start: b.start, end: b.end })),
    allowed: { salle: options.allowed?.salle ?? true, course: options.allowed?.course ?? true },
  });
  return { enabled: true, weekStart, proposal, ai: await coachAiStatus(db, now) };
}

const lineSchema = z
  .object({
    section: z.enum(["salle", "course"]),
    routineId: z.uuid().nullish(),
    runTemplateId: z.uuid().nullish(),
    date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ"),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM"),
    durationMinutes: z.number().int().min(10).max(720),
  })
  .refine((l) => (l.section === "salle" ? Boolean(l.routineId) && !l.runTemplateId : Boolean(l.runTemplateId) && !l.routineId), {
    message: "une séance de salle vient de la rotation, une sortie d'un modèle de sortie",
  });

export const applyWeekSchema = z.object({
  weekStart: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ"),
  lines: z.array(lineSchema).min(1, "aucune séance à inscrire").max(7),
});

/**
 * Inscrire la semaine vérifiée par Alex : tout ou rien, dans une transaction.
 * Chaque séance passe par `planSession` (étape 42 : rendez-vous + séance
 * prévue, reliés). Refusé si l'option est coupée, si une séance sort de la
 * semaine ou du futur, ou si elle chevauche un rendez-vous ou une autre ligne.
 */
export async function applyWeek(
  db: Queryable,
  input: z.input<typeof applyWeekSchema>,
  actor: Actor,
  now = new Date(),
): Promise<{ sessions: number }> {
  const data = applyWeekSchema.parse(input);
  const weekStart = startOfWeek(data.weekStart);
  return withTransaction(db, async (client) => {
    if (!(await getSportSettings(client)).coachEnabled) {
      throw new AppError("CONFLICT", "les conseils d'entraînement sont coupés (Sport › Plan, « Jours et forme »)");
    }
    const placed: { start: Date; end: Date }[] = [];
    for (const line of data.lines) {
      if (line.date < weekStart || line.date > addDays(weekStart, 6))
        throw new AppError("INVALID_INPUT", "une séance sort de la semaine proposée");
      const start = zonedTimeToInstant(line.date, line.time);
      const end = new Date(start.getTime() + line.durationMinutes * 60_000);
      if (start <= now) throw new AppError("INVALID_INPUT", `le ${dayLabel(line.date)} à ${line.time} est déjà passé`);
      const clash = (await busyBetween(client, start, end)).timed.length > 0 || placed.some((p) => p.start < end && p.end > start);
      if (clash) {
        throw new AppError("CONFLICT", `le ${dayLabel(line.date)} à ${line.time} chevauche un rendez-vous de l'agenda : change l'heure`);
      }
      placed.push({ start, end });
    }
    for (const line of data.lines) {
      await planSession(
        client,
        {
          section: line.section,
          routineId: line.routineId ?? null,
          runTemplateId: line.runTemplateId ?? null,
          date: line.date,
          time: line.time,
          durationMinutes: line.durationMinutes,
          weeks: 1,
        },
        actor,
      );
    }
    await audit(client, { actor, action: "sport.week_planned", details: { sessions: data.lines.length } });
    return { sessions: data.lines.length };
  });
}
