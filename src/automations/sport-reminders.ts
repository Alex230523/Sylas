import type { Pool, PoolClient, Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { notificationExists, notify } from "../lib/notifications/notifications";
import { addDays, localDate } from "../lib/time";
import { readMetric, readSleepHours } from "../domains/health/metrics";
import { autoCheckHabits, listHabits } from "../domains/journal/habits";
import { ruleNeedsHealth, type DayFacts } from "../domains/journal/format";
import { captureDay, isWritten } from "../domains/journal/entries";
import { createTask, getTask } from "../domains/tasks/tasks";
import { EQUIPMENT_LABELS, dueMaintenance, maintenanceWithTask, markMaintenanceDone, setMaintenanceTask } from "../domains/sport/equipment";
import { formatKm, sportLabel } from "../domains/sport/format";
import { awardMedals, evaluateGoals, noteRecords } from "../domains/sport/goals";
import { medalLabel, RECORD_LABELS } from "../domains/sport/progress";
import { readinessSuggestsLight, computeReadiness, READINESS_RULES } from "../domains/sport/readiness";
import { computeAndStoreReadiness, getReadiness, markReadinessNotified } from "../domains/sport/readiness-store";
import { getSportSettings } from "../domains/sport/plan";
import { listStravaActivities, STRAVA_NOTIFICATION_SOURCE } from "../domains/sport/strava";
import { isStravaRun, leavingSoon, recentRunStarts, unkeptActivities } from "../domains/sport/strava-kept";
import { getWorkout, listWorkouts, rotationState, workoutFacts } from "../domains/sport/workouts";
import type { AiDeps } from "../ai/gateway";
import { AppError } from "../lib/errors";
import { adviceAvailability, readAdvice, refreshAdvice } from "../domains/sport/ai-advice";

/**
 * Automatisations du lot 5 (catalogue : catalog.ts ; câblage : builtin.ts).
 * Aucune n'appelle Claude ; aucune notification ne contient une mesure de
 * santé, un nom de séance ou une note (ADR 0024, 0028, 0029).
 */

/** Une séance plus ancienne (import d'un historique d'Apple Santé) met tout à jour sans rien notifier. */
export const NOTIFY_RECENT_DAYS = 3;

export type WorkoutOutcome = { records: string[]; medals: string[]; goals: string[] };

/**
 * « Séance enregistrée seule » : records notés sur la séance, médailles,
 * objectifs atteints. Dans la transaction du moteur (lecture et écriture en
 * base seulement).
 */
export async function afterWorkoutRecorded(
  client: PoolClient,
  itemId: string,
  actor: Actor,
  now: Date,
  dryRun: boolean,
): Promise<WorkoutOutcome> {
  const workout = await getWorkout(client, itemId);
  if (!workout || workout.status !== "done") return { records: [], medals: [], goals: [] };
  if (dryRun) return { records: [], medals: [], goals: [] };
  const facts = await workoutFacts(client);
  const records = await noteRecords(client, itemId, actor, facts);
  const medals = await awardMedals(client, actor, itemId, facts);
  const goals = await evaluateGoals(client, actor, localDate(now));
  const recent = workout.startedAt.getTime() >= now.getTime() - NOTIFY_RECENT_DAYS * 86_400_000;
  if (recent && records.length) {
    await notify(client, {
      level: "success",
      title: `Nouveau record : ${records.map((r) => RECORD_LABELS[r]).join(" et ")} (${sportLabel(workout.sport).toLowerCase()})`,
      href: `/sport/seances/${itemId}`,
      itemId,
      source: "sport",
      dedupeKey: `sport:record:${itemId}`,
    });
  }
  if (recent) {
    for (const code of medals) {
      await notify(client, {
        level: "success",
        title: `Médaille : ${medalLabel(code)}`,
        href: "/sport/progres",
        source: "sport",
        dedupeKey: `sport:medal:${code}`,
        push: true,
      });
    }
  }
  for (const goal of goals) {
    await notify(client, {
      level: "success",
      title: `Objectif atteint : ${goal.title}`,
      href: "/sport/progres",
      itemId: goal.id,
      source: "sport",
      dedupeKey: `sport:goal:${goal.id}`,
      push: true,
    });
  }
  return { records, medals, goals: goals.map((g) => g.id) };
}

/**
 * « Séance adaptée à la forme » : forme du jour calculée depuis les mesures
 * (worker seulement) ; si elle est moyenne ou basse un jour d'entraînement,
 * une notification SANS détail propose la version allégée (une fois par jour).
 */
export async function checkReadiness(
  pool: Pool,
  keyring: Keyring,
  today: string,
  dryRun: boolean,
): Promise<{ level: string; notified: boolean; skipped?: string }> {
  const settings = await getSportSettings(pool);
  if (!settings.readinessEnabled) return { level: "unknown", notified: false, skipped: "coupée dans Réglages › Sport" };
  const readiness = dryRun
    ? computeReadiness({
        today,
        sleep: await readSleepHours(pool, keyring, addDays(today, -READINESS_RULES.baselineDays), today),
        hrv: await readMetric(pool, keyring, "hrv", addDays(today, -READINESS_RULES.baselineDays), today),
        restingHr: await readMetric(pool, keyring, "resting_hr", addDays(today, -READINESS_RULES.baselineDays), today),
      })
    : await computeAndStoreReadiness(pool, keyring, today);
  if (!readinessSuggestsLight(readiness.level)) return { level: readiness.level, notified: false };
  const state = await rotationState(pool, today);
  if (state.plan.kind !== "planned") return { level: readiness.level, notified: false };
  if (dryRun) return { level: readiness.level, notified: !(await getReadiness(pool, today))?.notifiedAt };
  if (!(await markReadinessNotified(pool, today))) return { level: readiness.level, notified: false };
  await notify(pool, {
    level: "info",
    title: "Séance du jour : version allégée proposée",
    body: `${state.plan.routine.name} : ouvre Sport pour la version allégée.`,
    href: "/sport",
    source: "sport",
    dedupeKey: `sport:readiness:${today}`,
    push: true,
  });
  return { level: readiness.level, notified: true };
}

/**
 * « Courses Strava à garder » (31/12/2026) : la veille du jour où une course vue chez Strava ne pourra plus être
 * montrée (cache de 7 jours), et si aucune séance de SYLAS ne lui correspond, un rappel d'aller exporter son
 * fichier. Une fois par jour au plus. Le rappel ne porte ni nom, ni distance, ni nombre : rien du cache n'est
 * copié, et il s'efface avec lui (`purgeStravaCache`). Strava débranché ou coupé : rien.
 */
export async function remindUnkeptRuns(
  db: Queryable,
  now: Date,
  today: string,
  dryRun: boolean,
): Promise<{ leaving: number; notified: boolean; skipped?: string }> {
  const connector = await db.query<{ enabled: boolean }>(`SELECT enabled FROM connectors WHERE kind = 'strava'`);
  if (!connector.rows.some((c) => c.enabled)) return { leaving: 0, notified: false, skipped: "Strava n'est pas branché" };
  const runs = (await listStravaActivities(db, now)).filter((a) => isStravaRun(a.sportType));
  const leaving = leavingSoon(unkeptActivities(runs, await recentRunStarts(db, now), now), now).length;
  if (!leaving) return { leaving, notified: false };
  const dedupeKey = `strava:a-garder:${today}`;
  if (await notificationExists(db, dedupeKey)) return { leaving, notified: false };
  if (dryRun) return { leaving, notified: true };
  await notify(db, {
    level: "info",
    title: "Une course vue chez Strava n'est pas encore gardée",
    body: "Demain au plus tard, SYLAS ne pourra plus la montrer. Exporte son fichier depuis Strava et dépose-le dans « Importer des courses » : il sera gardé pour toujours.",
    href: "/sport/importer",
    source: STRAVA_NOTIFICATION_SOURCE,
    dedupeKey,
    push: true,
  });
  return { leaving, notified: true };
}

/**
 * « Entretien du matériel » : une tâche quand un entretien arrive à son
 * intervalle de kilomètres (une seule à la fois) ; la tâche cochée remet le
 * compteur à zéro.
 */
export async function maintenanceTasks(
  pool: Pool,
  today: string,
  actor: Actor,
  dryRun: boolean,
): Promise<{ created: string[]; done: number }> {
  let done = 0;
  for (const m of await maintenanceWithTask(pool)) {
    const task = await getTask(pool, m.taskItemId);
    if (!task) {
      if (!dryRun) await setMaintenanceTask(pool, m.id, null);
      continue;
    }
    if (task.status !== "done") continue;
    if (!dryRun)
      await markMaintenanceDone(pool, m.id, actor, { on: task.completedAt ? localDate(task.completedAt) : today, automatic: true });
    done++;
  }
  const created: string[] = [];
  for (const m of await dueMaintenance(pool)) {
    if (m.taskItemId) continue;
    const title = `${EQUIPMENT_LABELS[m.equipmentKind]} « ${m.equipmentName} » : ${m.label}`;
    if (dryRun) {
      created.push(title);
      continue;
    }
    const context = (await pool.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id;
    const task = await createTask(
      pool,
      {
        title,
        notes: `${formatKm(m.sinceKm)} depuis le ${m.lastDoneOn} (tous les ${formatKm(m.intervalKm)}). Coche cette tâche une fois fait : le compteur repart de zéro.`,
        contextId: context ?? null,
        importance: 2,
        dueOn: today,
        status: "todo",
      },
      actor,
    );
    await setMaintenanceTask(pool, m.id, task.id);
    created.push(task.id);
  }
  return { created, done };
}

/** Ce que SYLAS sait d'un jour pour cocher les habitudes (mesures déchiffrées seulement si une règle en a besoin). */
async function dayFacts(db: Queryable, keyring: Keyring, day: string, needsHealth: boolean): Promise<DayFacts> {
  const workouts = (await listWorkouts(db, { from: day, to: day, status: "done" })).map((w) => ({
    sport: w.sport,
    minutes: Math.round((w.durationSeconds ?? 0) / 60),
  }));
  if (!needsHealth) return { workouts, sleepHours: null, steps: null, mindfulMinutes: null };
  const sleep = await readSleepHours(db, keyring, day, day);
  const steps = await readMetric(db, keyring, "steps", day, day);
  const mindful = await readMetric(db, keyring, "mindful", day, day);
  return { workouts, sleepHours: sleep[0]?.value ?? null, steps: steps[0]?.value ?? null, mindfulMinutes: mindful[0]?.value ?? null };
}

/**
 * « Habitudes cochées seules » : aujourd'hui et hier (Apple Santé envoie
 * parfois tard). Une habitude déjà cochée ou décochée n'est pas touchée.
 */
export async function autoHabits(pool: Pool, keyring: Keyring, today: string, actor: Actor, dryRun: boolean): Promise<number> {
  const habits = (await listHabits(pool)).filter((h) => h.autoRule);
  if (!habits.length) return 0;
  const needsHealth = habits.some((h) => ruleNeedsHealth(h.autoRule!));
  let checked = 0;
  for (const day of [addDays(today, -1), today]) {
    const facts = await dayFacts(pool, keyring, day, needsHealth);
    if (dryRun) continue;
    checked += await autoCheckHabits(pool, day, facts, actor);
  }
  return checked;
}

/**
 * « Journal du soir » : la journée est photographiée (même sans texte, elle
 * est gardée) ; si Alex n'a encore rien écrit, une notification l'invite à
 * le faire. Ni texte ni humeur dans la notification.
 */
export async function eveningJournal(
  pool: Pool,
  keyring: Keyring,
  today: string,
  actor: Actor,
  dryRun: boolean,
): Promise<{ captured: boolean; notified: boolean }> {
  const written = await isWritten(pool, today);
  if (dryRun) return { captured: true, notified: !written };
  await captureDay(pool, keyring, today, actor, { automatic: true });
  if (written) return { captured: true, notified: false };
  const sent = await notify(pool, {
    level: "info",
    title: "Ton journal du jour t'attend",
    body: "La journée est déjà notée : il manque tes mots et ton humeur.",
    href: "/journal",
    source: "journal",
    dedupeKey: `journal:${today}`,
    push: true,
  });
  return { captured: true, notified: Boolean(sent) };
}

/** Une séance plus vieille que ça (import d'un historique) ne fait pas réécrire le conseil. */
export const ADVICE_RECENT_DAYS = 3;

export type AdviceAfterWorkout = { written: boolean; reason?: string };

/**
 * « Conseil réécrit après chaque séance » (31/12/2026, ADR 0083, « oui » d'Alex) : quand une séance récente
 * arrive, le conseil par IA se réécrit seul. Rien ne part si la catégorie « Sport et forme » n'est pas cochée.
 * Un envoi de plusieurs séances d'un coup ne fait qu'un appel : la première réécrit le conseil, qui connaît
 * alors les autres. Pas de plafond propre ; le budget général de l'IA (Réglages › IA) reste la limite.
 */
export async function adviceAfterWorkout(
  pool: Pool,
  ai: AiDeps,
  itemId: string,
  actor: Actor,
  now: Date,
  dryRun: boolean,
): Promise<AdviceAfterWorkout> {
  const workout = await getWorkout(pool, itemId);
  if (!workout || workout.status !== "done") return { written: false, reason: "séance pas encore faite" };
  if (workout.startedAt.getTime() < now.getTime() - ADVICE_RECENT_DAYS * 86_400_000) return { written: false, reason: "séance ancienne" };
  const availability = await adviceAvailability(pool);
  if (!availability.available) return { written: false, reason: "conseil par IA pas activé" };
  const stored = await readAdvice(pool, ai.keyring);
  if (stored && stored.newSessions === 0) return { written: false, reason: "le conseil connaît déjà cette séance" };
  if (dryRun) return { written: true };
  try {
    await refreshAdvice(pool, ai, actor, localDate(now));
    return { written: true };
  } catch (error) {
    // Pas de clé, budget atteint, réponse illisible, rien à analyser : pas une panne de la règle.
    if (error instanceof AppError && (error.code === "UNAVAILABLE" || error.code === "INVALID_INPUT"))
      return { written: false, reason: "l'IA n'a pas pu écrire le conseil" };
    throw error;
  }
}
