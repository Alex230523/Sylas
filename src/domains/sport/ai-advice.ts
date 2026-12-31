import type { Pool } from "pg";
import type { Actor } from "../../lib/audit/audit";
import { audit } from "../../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { addDays, localDate, localTime, startOfLocalDay, startOfWeek, TIME_ZONE } from "../../lib/time";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../../ai/gateway";
import { checkTarget, PROVIDERS, type ProviderId } from "../../ai/policy";
import {
  adviceJsonSchema,
  adviceResultSchema,
  adviceSystemPrompt,
  adviceUserContent,
  SPORT_ADVICE_FACTS_REVISION,
  SPORT_ADVICE_PROMPT_VERSION,
  type AdviceFacts,
  type SportAdvice,
} from "../../ai/prompts/sport-advice";
import { loadProviders, loadRoute } from "../../ai/routing";
import { busyBetween } from "../calendar/events";
import { readSleepHours } from "../health/metrics";
import { DEFAULT_TIME, dayLabel, findSlot, ROUTINE_MINUTES, usualTime } from "./coach";
import { stripControl } from "../../ai/untrusted";
import { feelingLabel, sportLabel, type Sport } from "./format";
import { monthSummary } from "./month-summary";
import type { WorkoutFact } from "./progress";
import { workoutFacts } from "./workouts";
import { listGoals } from "./goals";
import { formatSet } from "./performance";
import { getSportSettings, listRoutines } from "./plan";
import { planSession, upcomingPlanned } from "./planning";
import type { AdviceScope } from "./advice-labels";
import { recordAdvice } from "./advice-log";
import { formatRaceTime, targetPace } from "./progress";
import { READINESS_LABELS, READINESS_REASON_LABELS } from "./readiness";
import { getReadiness } from "./readiness-store";
import { orderRoutines } from "./rotation";
import { listRunTemplates } from "./run-templates";
import { suggestedMinutes } from "./running";
import { exerciseHistory, listWorkoutSets } from "./sets";

/**
 * Le conseil sport écrit par l'IA (30/12/2026, ADR 0079, décision d'Alex).
 *
 * Ce qui part : des faits sur les quatre dernières semaines — séances de SYLAS (Apple Santé, saisie, fichiers,
 * archive), séries de la dernière séance de salle, objectifs de course, forme du jour, sommeil des sept
 * dernières nuits ; depuis le 31/12/2026 (ADR 0082, « oui » d'Alex) : la fréquence cardiaque moyenne et
 * maximale de chaque séance, son ressenti, sa note raccourcie, et les chiffres du mois. Ce qui ne part
 * jamais : le cache de l'API Strava (accord de l'API, ADR 0028), les traces (lieux), le reste de la zone santé.
 *
 * Rien ne part tant qu'Alex n'a pas coché « Sport et forme » pour un fournisseur dans Réglages › IA. Le conseil
 * s'écrit à sa demande (un bouton) : pas d'appel automatique, donc pas de dépense surprise.
 */

const ADVICE_CONTEXT = "sport:conseil-ia";
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]!;
const round1 = (n: number) => Math.round(n * 10) / 10;

type RecentRow = {
  item_id: string;
  day: string;
  sport: Sport;
  duration_seconds: number | null;
  distance_m: number | null;
  routine_name: string | null;
  gym: boolean;
  avg_hr: number | null;
  max_hr: number | null;
  feeling: number | null;
  notes: string | null;
};

/** Une note de séance part raccourcie : assez pour le sens, pas un journal entier. */
export const ADVICE_NOTE_MAX = 240;

function paceOf(distanceM: number | null, seconds: number | null): string | null {
  if (!distanceM || !seconds || distanceM < 500) return null;
  return targetPace(distanceM, seconds);
}

function monthFacts(facts: readonly WorkoutFact[], today: string): NonNullable<AdviceFacts["month"]> {
  const m = monthSummary(facts, today);
  const hours = (minutes: number) => round1(minutes / 60);
  return {
    label: m.label,
    complete: m.complete,
    sessions: m.current.sessions,
    activeDays: m.current.activeDays,
    hours: hours(m.current.minutes),
    gymSessions: m.current.gymSessions,
    runs: m.current.runs,
    runKm: m.current.runKm,
    previous: {
      label: m.previousLabel,
      sessions: m.previous.sessions,
      hours: hours(m.previous.minutes),
      gymSessions: m.previous.gymSessions,
      runs: m.previous.runs,
      runKm: m.previous.runKm,
    },
  };
}

/** Une séance du catalogue : la référence que l'IA voit, et ce que SYLAS inscrira. */
export type CatalogueEntry = {
  ref: string;
  section: "salle" | "course";
  name: string;
  minutes: number;
  routineId: string | null;
  runTemplateId: string | null;
};

/**
 * La fenêtre du plan : de demain à dimanche ; le samedi et le dimanche, toute la semaine suivante (il ne reste
 * rien à organiser dans celle-ci).
 */
export function planWindow(today: string): { from: string; to: string } {
  const monday = startOfWeek(today);
  const left = 6 - Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${monday}T12:00:00Z`)) / 86_400_000);
  if (left >= 2) return { from: addDays(today, 1), to: addDays(monday, 6) };
  return { from: addDays(monday, 7), to: addDays(monday, 13) };
}

/** Les séances types de la rotation et les modèles de sortie d'Alex, sous des références courtes. */
export async function sessionCatalogue(db: Queryable): Promise<CatalogueEntry[]> {
  const [routines, templates] = await Promise.all([listRoutines(db), listRunTemplates(db)]);
  const entries: Omit<CatalogueEntry, "ref">[] = [
    ...orderRoutines(routines)
      .slice(0, 8)
      .map((r) => ({ section: "salle" as const, name: r.name, minutes: ROUTINE_MINUTES, routineId: r.id, runTemplateId: null })),
    ...templates.slice(0, 8).map((t) => ({
      section: "course" as const,
      name: t.name,
      minutes: suggestedMinutes(t.blocks),
      routineId: null,
      runTemplateId: t.id,
    })),
  ];
  return entries.map((e, i) => ({ ...e, ref: `s${i + 1}` }));
}

/** Les faits envoyés. Exporté pour l'écran « ce qui part » et pour les tests : ce que l'on voit est ce qui part. */
export async function adviceFacts(
  db: Queryable,
  keyring: Keyring,
  today = localDate(),
): Promise<{ facts: AdviceFacts; exerciseRefs: string[]; catalogue: CatalogueEntry[]; plannedRefs: Record<string, string> }> {
  const thisWeek = startOfWeek(today);
  const from = addDays(thisWeek, -28);
  const rows = (
    await db.query<RecentRow>(
      `SELECT w.item_id, to_char(w.started_at AT TIME ZONE $1, 'YYYY-MM-DD') AS day, w.sport, w.duration_seconds, w.distance_m,
              coalesce(w.routine_snapshot->>'name', r.name) AS routine_name,
              (w.routine_id IS NOT NULL OR w.source = 'basic_fit' OR w.sport = 'strength') AS gym,
              w.avg_hr, w.max_hr, w.feeling, w.notes
         FROM workouts w JOIN items i ON i.id = w.item_id LEFT JOIN sport_routines r ON r.id = w.routine_id
        WHERE w.status = 'done' AND i.archived_at IS NULL AND w.started_at >= $2
        ORDER BY w.started_at DESC`,
      [TIME_ZONE, startOfLocalDay(from)],
    )
  ).rows;

  const weeks: AdviceFacts["weeks"] = [];
  for (let start = from; start <= thisWeek; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const inWeek = rows.filter((r) => r.day >= start && r.day <= end);
    const runs = inWeek.filter((r) => r.sport === "running");
    const gym = inWeek.filter((r) => r.gym);
    weeks.push({
      start,
      sessions: inWeek.length,
      gymSessions: gym.length,
      gymMinutes: Math.round(gym.reduce((n, r) => n + (r.duration_seconds ?? 0), 0) / 60),
      runs: runs.length,
      runKm: round1(runs.reduce((n, r) => n + (r.distance_m ?? 0), 0) / 1000),
    });
  }

  const [settings, goals, readiness, planned, sleepPoints, catalogue] = await Promise.all([
    getSportSettings(db),
    listGoals(db, today),
    getReadiness(db, today),
    upcomingPlanned(db, today),
    readSleepHours(db, keyring, addDays(today, -6), today),
    sessionCatalogue(db),
  ]);

  // Les dix prochaines séances prévues : l'IA les voit sous une référence courte, jamais leur identifiant.
  const upcoming = planned.filter((p) => p.state === "upcoming").slice(0, 10);
  const lastGym = rows.find((r) => r.gym);
  let gym: AdviceFacts["gym"] = null;
  const exerciseRefs: string[] = [];
  if (lastGym) {
    const sets = (await listWorkoutSets(db, lastGym.item_id)).filter((s) => !s.invalid);
    const ids = [...new Set(sets.map((s) => s.exerciseId))];
    const history = await exerciseHistory(db, ids);
    const exercises = ids.slice(0, 12).map((id, index) => {
      const mine = sets.filter((s) => s.exerciseId === id);
      const before = (history.get(id) ?? []).filter((s) => !s.invalid && s.startedAt < mine[0]!.startedAt);
      const previousWorkout = before.length ? before.reduce((a, b) => (b.startedAt > a.startedAt ? b : a)).workoutId : null;
      const bodyweight = mine[0]!.equipment === "bodyweight";
      const ref = `e${index + 1}`;
      exerciseRefs.push(ref);
      return {
        ref,
        name: mine[0]!.name,
        sets: mine.map((s) => formatSet(s, bodyweight)),
        previous: before.filter((s) => s.workoutId === previousWorkout).map((s) => formatSet(s, bodyweight)),
      };
    });
    if (exercises.length) gym = { day: lastGym.day, routine: lastGym.routine_name, exercises };
  }

  const nights = sleepPoints.filter((p) => Number.isFinite(p.value) && p.value > 0);
  const facts: AdviceFacts = {
    today,
    weekday: weekdayOf(today),
    weeks,
    timeReading: settings.timeDisplay === "pace" ? "allure par km" : "temps total",
    trainingWeekdays: settings.trainingWeekdays.map((d) => WEEKDAYS[d % 7]!),
    recent: rows.slice(0, 12).map((r) => ({
      day: r.day,
      sport: sportLabel(r.sport),
      minutes: r.duration_seconds ? Math.round(r.duration_seconds / 60) : null,
      km: r.distance_m ? round1(r.distance_m / 1000) : null,
      pace: r.sport === "running" ? paceOf(r.distance_m, r.duration_seconds) : null,
      routine: r.routine_name,
      avgHr: r.avg_hr,
      maxHr: r.max_hr,
      feeling: feelingLabel(r.feeling),
      note: r.notes?.trim() ? stripControl(r.notes).replace(/\s+/g, " ").trim().slice(0, ADVICE_NOTE_MAX) : null,
    })),
    month: monthFacts(await workoutFacts(db, { from: addDays(today, -70), to: today }), today),
    planned: upcoming.map((p, i) => ({ ref: `p${i + 1}`, day: localDate(p.start), name: p.name })),
    goals: goals
      .filter((g) => g.kind === "race" && g.status === "active" && g.raceOn && g.raceOn >= today && g.raceDistanceM)
      .slice(0, 3)
      .map((g) => ({
        title: g.title,
        day: g.raceOn!,
        daysLeft: Math.round((Date.parse(`${g.raceOn}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000),
        km: round1(g.raceDistanceM! / 1000),
        target: g.raceTargetSeconds ? formatRaceTime(g.raceTargetSeconds) : null,
        targetPace: g.raceTargetSeconds ? targetPace(g.raceDistanceM!, g.raceTargetSeconds) : null,
      })),
    readiness:
      readiness && readiness.level !== "unknown"
        ? { level: READINESS_LABELS[readiness.level], reasons: readiness.reasons.map((r) => READINESS_REASON_LABELS[r]) }
        : null,
    sleep: nights.length
      ? {
          nights: nights.length,
          averageHours: round1(nights.reduce((n, p) => n + p.value, 0) / nights.length),
          shortNights: nights.filter((p) => p.value < 6).length,
        }
      : null,
    catalogue: catalogue.map((c) => ({ ref: c.ref, kind: c.section, name: c.name, minutes: c.minutes })),
    window: planWindow(today),
    gym,
  };
  return { facts, exerciseRefs, catalogue, plannedRefs: Object.fromEntries(upcoming.map((p, i) => [`p${i + 1}`, p.workoutId])) };
}

export type AdviceAvailability =
  { available: true; provider: ProviderId; providerLabel: string; local: boolean } | { available: false; reason: string };

/** Le conseil peut-il s'écrire ? Sinon pourquoi, en une phrase (catégorie « Sport et forme » pas cochée, fournisseur éteint…). */
export async function adviceAvailability(db: Queryable): Promise<AdviceAvailability> {
  const [route, providers] = await Promise.all([loadRoute(db, "conseil-sport"), loadProviders(db)]);
  const refusals: string[] = [];
  for (const target of [route.primary, route.fallback]) {
    if (!target) continue;
    const refusal = checkTarget("conseil-sport", target, providers);
    if (!refusal) {
      const definition = PROVIDERS[target.provider];
      return { available: true, provider: target.provider, providerLabel: definition.label, local: definition.local };
    }
    refusals.push(refusal.reason);
  }
  return { available: false, reason: refusals[0] ?? "aucun fournisseur d'IA n'est réglé pour le conseil sport" };
}

/**
 * Une séance proposée pour la semaine : ce que l'IA a choisi (jour, séance du catalogue, raison) et l'heure que
 * SYLAS a trouvée libre dans l'agenda. `time` nul : pas de créneau libre ce jour-là. `appliedAt` : inscrite.
 */
export type PlanLine = {
  key: string;
  date: string;
  time: string | null;
  minutes: number;
  section: "salle" | "course";
  routineId: string | null;
  runTemplateId: string | null;
  title: string;
  why: string;
  appliedAt: string | null;
};

/**
 * Un changement proposé sur une séance déjà prévue (31/12/2026, conseiller unique, étape 2) : la déplacer ou
 * l'annuler. L'IA n'a vu qu'une référence (p1, p2…) : la séance est retrouvée ici.
 */
export type ChangeLine = {
  action: "move" | "cancel";
  workoutId: string;
  title: string;
  /** Le jour où la séance était prévue quand le conseil a été écrit. */
  from: string;
  to: string | null;
  why: string;
};

type StoredPayload = { advice: SportAdvice; exercises: Record<string, string>; plan?: PlanLine[]; changes?: ChangeLine[] };

export type StoredAdvice = StoredPayload & {
  plan: PlanLine[];
  changes: ChangeLine[];
  generatedAt: Date;
  factsDay: string;
  provider: string;
  /** Séances faites ou saisies depuis que le conseil a été écrit : il ne les connaît pas (lot 5 de la refonte). */
  newSessions: number;
};

/** L'heure habituelle de chaque section, d'après les débuts des huit dernières semaines. */
async function usualTimes(db: Queryable, today: string): Promise<Record<"salle" | "course", string>> {
  const rows = (
    await db.query<{ started_at: Date; gym: boolean; sport: string }>(
      `SELECT w.started_at, w.sport, (w.source = 'basic_fit' OR w.routine_id IS NOT NULL) AS gym
         FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE w.status = 'done' AND i.archived_at IS NULL AND w.started_at >= $1`,
      [startOfLocalDay(addDays(today, -56))],
    )
  ).rows;
  const times = (keep: (r: (typeof rows)[number]) => boolean) => rows.filter(keep).map((r) => localTime(r.started_at));
  // Une habitude hors de la journée (séance saisie de nuit, montre mal réglée) ne sert pas d'heure proposée.
  const sane = (time: string | null) => (time && time >= "07:00" && time <= "21:00" ? time : DEFAULT_TIME);
  return {
    salle: sane(usualTime(times((r) => r.gym))),
    course: sane(usualTime(times((r) => !r.gym && r.sport === "running"))),
  };
}

/** Un créneau libre pour cette séance ce jour-là, autour de l'heure habituelle ; nul s'il n'y en a pas. */
async function slotFor(db: Queryable, line: Pick<PlanLine, "date" | "minutes">, preferred: string, now: Date): Promise<string | null> {
  const busy = await busyBetween(db, startOfLocalDay(line.date), startOfLocalDay(addDays(line.date, 1)));
  return findSlot(
    line.date,
    preferred,
    line.minutes,
    busy.timed.map((b) => ({ start: b.start, end: b.end })),
    now,
  );
}

export async function readAdvice(db: Queryable, keyring: Keyring): Promise<StoredAdvice | null> {
  const row = (
    await db.query<{ generated_at: Date; facts_day: string; advice_enc: string; provider: string }>(
      `SELECT generated_at, facts_day::text AS facts_day, advice_enc, provider FROM sport_ai_advice`,
    )
  ).rows[0];
  if (!row) return null;
  const payload = JSON.parse(decryptField(keyring, row.advice_enc, ADVICE_CONTEXT)) as StoredPayload;
  const since = (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE w.status = 'done' AND i.archived_at IS NULL AND (i.created_at > $1 OR coalesce(w.ended_at, w.started_at) > $1)`,
      [row.generated_at],
    )
  ).rows[0]!.n;
  return {
    ...payload,
    plan: payload.plan ?? [],
    changes: payload.changes ?? [],
    generatedAt: row.generated_at,
    factsDay: row.facts_day,
    provider: row.provider,
    newSessions: since,
  };
}

/** Efface le conseil gardé (Alex décoche la catégorie, ou n'en veut plus). */
export async function clearAdvice(db: Queryable, actor: Actor): Promise<void> {
  await db.query(`DELETE FROM sport_ai_advice`);
  await audit(db, { actor, action: "sport.ai_advice_cleared" });
}

/**
 * Demande un nouveau conseil : lit les faits, appelle l'IA par la passerelle (clé, budget, politique des données,
 * journal des appels), valide la réponse et la garde chiffrée. Rien n'est appliqué au plan : c'est un texte.
 */
export async function refreshAdvice(pool: Pool, ai: AiDeps, actor: Actor, today = localDate()): Promise<StoredAdvice> {
  const { facts, exerciseRefs, catalogue, plannedRefs } = await adviceFacts(pool, ai.keyring, today);
  const taken = facts.planned.map((p) => p.day);
  if (!facts.recent.length) throw new AppError("INVALID_INPUT", "pas encore de séance sur les quatre dernières semaines : rien à analyser");
  const call = callClaudeJson(
    pool,
    ai,
    {
      purpose: "conseil-sport",
      system: adviceSystemPrompt(),
      messages: [{ role: "user", content: adviceUserContent(facts) }],
      jsonSchema: adviceJsonSchema(
        exerciseRefs,
        catalogue.map((c) => c.ref),
        facts.planned.map((p) => p.ref),
      ),
      maxTokens: 2300,
      actor,
    },
    (raw) =>
      adviceResultSchema(exerciseRefs, today, addDays(today, 10), {
        refs: catalogue.map((c) => c.ref),
        from: facts.window.from,
        to: facts.window.to,
        taken,
        planned: facts.planned,
      }).parse(raw),
  );
  const result = await call.catch((error: unknown) => {
    if (error instanceof AiUnavailableError) throw new AppError("UNAVAILABLE", error.message);
    if (error instanceof AiCallError) throw new AppError("UNAVAILABLE", "l'IA n'a pas pu écrire le conseil : réessaie");
    throw error;
  });
  const exercises = Object.fromEntries((facts.gym?.exercises ?? []).map((e) => [e.ref, e.name]));
  // L'IA a choisi le jour et la séance ; l'heure se trouve ici, dans l'agenda d'Alex, qui n'est jamais parti.
  const now = ai.now?.() ?? new Date();
  const preferred = await usualTimes(pool, today);
  const plan: PlanLine[] = [];
  for (const p of result.value.plan) {
    const entry = catalogue.find((c) => c.ref === p.ref)!;
    plan.push({
      key: `${p.day}:${entry.section}`,
      date: p.day,
      time: await slotFor(pool, { date: p.day, minutes: entry.minutes }, preferred[entry.section], now),
      minutes: entry.minutes,
      section: entry.section,
      routineId: entry.routineId,
      runTemplateId: entry.runTemplateId,
      title: entry.name,
      why: p.why,
      appliedAt: null,
    });
  }
  const changes: ChangeLine[] = (result.value.changes ?? []).flatMap((c) => {
    const workoutId = plannedRefs[c.ref];
    const seen = facts.planned.find((p) => p.ref === c.ref);
    return workoutId && seen ? [{ action: c.action, workoutId, title: seen.name, from: seen.day, to: c.day, why: c.why }] : [];
  });
  const payload: StoredPayload = { advice: result.value, exercises, plan, changes };
  const row = await pool.query<{ generated_at: Date }>(
    `INSERT INTO sport_ai_advice (id, generated_at, facts_day, advice_enc, provider, prompt_version) VALUES (true, now(), $1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET generated_at = now(), facts_day = EXCLUDED.facts_day, advice_enc = EXCLUDED.advice_enc,
       provider = EXCLUDED.provider, prompt_version = EXCLUDED.prompt_version
     RETURNING generated_at`,
    [
      today,
      encryptField(ai.keyring, JSON.stringify(payload), ADVICE_CONTEXT),
      result.provider,
      `${SPORT_ADVICE_PROMPT_VERSION}+${SPORT_ADVICE_FACTS_REVISION}`,
    ],
  );
  // L'historique garde ce que le conseiller a dit (chiffré), pour le relire plus tard.
  const stamp = row.rows[0]!.generated_at;
  const said: [AdviceScope, string, string][] = [
    ["week", result.value.overview.headline, [result.value.overview.text, result.value.week.text].filter(Boolean).join(" ")],
    ["gym", "Bilan de la dernière séance de salle", result.value.gym.review],
    ["run", "Où tu en es en course", result.value.run.gap],
  ];
  for (const [scope, title, why] of said)
    if (why.trim())
      await recordAdvice(
        pool,
        ai.keyring,
        { source: "ai", scope, kind: "text", dedupeKey: `ai:text:${scope}:${stamp.toISOString()}`, body: { title: title || "Avis", why } },
        stamp,
      );
  // L'audit note qu'un conseil a été demandé et à qui ; jamais son texte ni un chiffre.
  await audit(pool, { actor, action: "sport.ai_advice_generated", details: { provider: result.provider } });
  return { ...payload, plan, changes, generatedAt: row.rows[0]!.generated_at, factsDay: today, provider: result.provider, newSessions: 0 };
}

/**
 * Inscrire dans l'agenda les séances proposées qu'Alex a cochées : tout ou rien. Le navigateur n'envoie que des
 * clés : la séance, le jour et la durée viennent du conseil gardé. L'heure est cherchée de nouveau au moment
 * d'inscrire (l'agenda a pu changer) ; un jour sans créneau, ou qui a reçu une séance entre-temps, refuse tout.
 */
export async function applyAdvicePlan(
  db: Queryable,
  keyring: Keyring,
  input: { keys: readonly string[] },
  actor: Actor,
  now = new Date(),
): Promise<{ sessions: number }> {
  const keys = [...new Set(input.keys)].slice(0, 7);
  if (!keys.length) throw new AppError("INVALID_INPUT", "aucune séance cochée");
  return withTransaction(db, async (client) => {
    await client.query(`SELECT 1 FROM sport_ai_advice FOR UPDATE`);
    const stored = await readAdvice(client, keyring);
    if (!stored) throw new AppError("NOT_FOUND", "il n'y a plus de conseil : demandes-en un nouveau");
    const today = localDate(now);
    const preferred = await usualTimes(client, today);
    const planned = (await upcomingPlanned(client, today)).filter((p) => p.state === "upcoming");
    const chosen = stored.plan.filter((l) => keys.includes(l.key));
    if (chosen.length !== keys.length) throw new AppError("NOT_FOUND", "cette proposition n'existe plus : actualise le conseil");
    const placed: { line: PlanLine; time: string }[] = [];
    for (const line of chosen) {
      if (line.appliedAt) throw new AppError("CONFLICT", `la séance du ${dayLabel(line.date)} est déjà inscrite`);
      if (line.date <= today) throw new AppError("CONFLICT", `le ${dayLabel(line.date)} est passé : actualise le conseil`);
      if (planned.some((p) => localDate(p.start) === line.date && p.section === line.section)) {
        throw new AppError("CONFLICT", `tu as déjà une séance prévue le ${dayLabel(line.date)}`);
      }
      const time = await slotFor(client, line, line.time ?? preferred[line.section], now);
      if (!time) throw new AppError("CONFLICT", `pas de créneau libre le ${dayLabel(line.date)} : décoche cette séance`);
      placed.push({ line, time });
    }
    for (const { line, time } of placed) {
      await planSession(
        client,
        {
          section: line.section,
          routineId: line.routineId,
          runTemplateId: line.runTemplateId,
          date: line.date,
          time,
          durationMinutes: line.minutes,
          weeks: 1,
        },
        actor,
      );
    }
    const stamp = now.toISOString();
    const plan = stored.plan.map((l) => {
      const done = placed.find((p) => p.line.key === l.key);
      return done ? { ...l, time: done.time, appliedAt: stamp } : l;
    });
    const payload: StoredPayload = { advice: stored.advice, exercises: stored.exercises, plan };
    await client.query(`UPDATE sport_ai_advice SET advice_enc = $1`, [encryptField(keyring, JSON.stringify(payload), ADVICE_CONTEXT)]);
    await audit(client, { actor, action: "sport.week_planned", details: { sessions: placed.length } });
    return { sessions: placed.length };
  });
}
