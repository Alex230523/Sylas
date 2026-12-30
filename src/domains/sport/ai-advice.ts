import type { Pool } from "pg";
import type { Actor } from "../../lib/audit/audit";
import { audit } from "../../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { addDays, localDate, startOfLocalDay, startOfWeek, TIME_ZONE } from "../../lib/time";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../../ai/gateway";
import { checkTarget, PROVIDERS, type ProviderId } from "../../ai/policy";
import {
  adviceJsonSchema,
  adviceResultSchema,
  adviceSystemPrompt,
  adviceUserContent,
  SPORT_ADVICE_PROMPT_VERSION,
  type AdviceFacts,
  type SportAdvice,
} from "../../ai/prompts/sport-advice";
import { loadProviders, loadRoute } from "../../ai/routing";
import { readSleepHours } from "../health/metrics";
import { sportLabel, type Sport } from "./format";
import { listGoals } from "./goals";
import { formatSet } from "./performance";
import { getSportSettings } from "./plan";
import { upcomingPlanned } from "./planning";
import { formatRaceTime, targetPace } from "./progress";
import { READINESS_LABELS, READINESS_REASON_LABELS } from "./readiness";
import { getReadiness } from "./readiness-store";
import { exerciseHistory, listWorkoutSets } from "./sets";

/**
 * Le conseil sport écrit par l'IA (30/12/2026, ADR 0079, décision d'Alex).
 *
 * Ce qui part : des faits sur les quatre dernières semaines — séances de SYLAS (Apple Santé, saisie, fichiers,
 * archive), séries de la dernière séance de salle, objectifs de course, forme du jour, sommeil des sept
 * dernières nuits. Ce qui ne part jamais : le cache de l'API Strava (accord de l'API, ADR 0028), les traces
 * (lieux), les notes, la fréquence cardiaque, le reste de la zone santé.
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
};

function paceOf(distanceM: number | null, seconds: number | null): string | null {
  if (!distanceM || !seconds || distanceM < 500) return null;
  return targetPace(distanceM, seconds);
}

/** Les faits envoyés. Exporté pour l'écran « ce qui part » et pour les tests : ce que l'on voit est ce qui part. */
export async function adviceFacts(
  db: Queryable,
  keyring: Keyring,
  today = localDate(),
): Promise<{ facts: AdviceFacts; exerciseRefs: string[] }> {
  const thisWeek = startOfWeek(today);
  const from = addDays(thisWeek, -28);
  const rows = (
    await db.query<RecentRow>(
      `SELECT w.item_id, to_char(w.started_at AT TIME ZONE $1, 'YYYY-MM-DD') AS day, w.sport, w.duration_seconds, w.distance_m,
              coalesce(w.routine_snapshot->>'name', r.name) AS routine_name,
              (w.routine_id IS NOT NULL OR w.source = 'basic_fit' OR w.sport = 'strength') AS gym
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

  const [settings, goals, readiness, planned, sleepPoints] = await Promise.all([
    getSportSettings(db),
    listGoals(db, today),
    getReadiness(db, today),
    upcomingPlanned(db, today),
    readSleepHours(db, keyring, addDays(today, -6), today),
  ]);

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
    trainingWeekdays: settings.trainingWeekdays.map((d) => WEEKDAYS[d % 7]!),
    recent: rows.slice(0, 12).map((r) => ({
      day: r.day,
      sport: sportLabel(r.sport),
      minutes: r.duration_seconds ? Math.round(r.duration_seconds / 60) : null,
      km: r.distance_m ? round1(r.distance_m / 1000) : null,
      pace: r.sport === "running" ? paceOf(r.distance_m, r.duration_seconds) : null,
      routine: r.routine_name,
    })),
    planned: planned
      .filter((p) => p.state === "upcoming")
      .slice(0, 10)
      .map((p) => ({ day: localDate(p.start), name: p.name })),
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
    gym,
  };
  return { facts, exerciseRefs };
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

export type StoredAdvice = {
  advice: SportAdvice;
  generatedAt: Date;
  factsDay: string;
  provider: string;
  exercises: Record<string, string>;
};

type StoredPayload = { advice: SportAdvice; exercises: Record<string, string> };

export async function readAdvice(db: Queryable, keyring: Keyring): Promise<StoredAdvice | null> {
  const row = (
    await db.query<{ generated_at: Date; facts_day: string; advice_enc: string; provider: string }>(
      `SELECT generated_at, facts_day::text AS facts_day, advice_enc, provider FROM sport_ai_advice`,
    )
  ).rows[0];
  if (!row) return null;
  const payload = JSON.parse(decryptField(keyring, row.advice_enc, ADVICE_CONTEXT)) as StoredPayload;
  return { ...payload, generatedAt: row.generated_at, factsDay: row.facts_day, provider: row.provider };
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
  const { facts, exerciseRefs } = await adviceFacts(pool, ai.keyring, today);
  if (!facts.recent.length) throw new AppError("INVALID_INPUT", "pas encore de séance sur les quatre dernières semaines : rien à analyser");
  const call = callClaudeJson(
    pool,
    ai,
    {
      purpose: "conseil-sport",
      system: adviceSystemPrompt(),
      messages: [{ role: "user", content: adviceUserContent(facts) }],
      jsonSchema: adviceJsonSchema(exerciseRefs),
      maxTokens: 1400,
      actor,
    },
    (raw) => adviceResultSchema(exerciseRefs, today, addDays(today, 10)).parse(raw),
  );
  const result = await call.catch((error: unknown) => {
    if (error instanceof AiUnavailableError) throw new AppError("UNAVAILABLE", error.message);
    if (error instanceof AiCallError) throw new AppError("UNAVAILABLE", "l'IA n'a pas pu écrire le conseil : réessaie");
    throw error;
  });
  const exercises = Object.fromEntries((facts.gym?.exercises ?? []).map((e) => [e.ref, e.name]));
  const payload: StoredPayload = { advice: result.value, exercises };
  const row = await pool.query<{ generated_at: Date }>(
    `INSERT INTO sport_ai_advice (id, generated_at, facts_day, advice_enc, provider, prompt_version) VALUES (true, now(), $1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET generated_at = now(), facts_day = EXCLUDED.facts_day, advice_enc = EXCLUDED.advice_enc,
       provider = EXCLUDED.provider, prompt_version = EXCLUDED.prompt_version
     RETURNING generated_at`,
    [today, encryptField(ai.keyring, JSON.stringify(payload), ADVICE_CONTEXT), result.provider, SPORT_ADVICE_PROMPT_VERSION],
  );
  // L'audit note qu'un conseil a été demandé et à qui ; jamais son texte ni un chiffre.
  await audit(pool, { actor, action: "sport.ai_advice_generated", details: { provider: result.provider } });
  return { ...payload, generatedAt: row.rows[0]!.generated_at, factsDay: today, provider: result.provider };
}
