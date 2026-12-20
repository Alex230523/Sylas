import { addDays } from "../../lib/time";
import { MUSCLES, type LoadUnit, type Muscle, type TargetUnit } from "./exercises";

/**
 * Performances de salle (plan unique 41), fonctions pures : dernière
 * performance, records et volume d'un exercice (une variante est un exercice
 * à part), et les muscles travaillés récemment.
 *
 * Trois mesures qui ne se mélangent jamais :
 * - la charge maximale, comparée en kilos (une livre vaut 0,45359237 kg) ;
 * - les répétitions à charge égale : à une charge donnée, le plus de répétitions ;
 * - le volume d'une séance, par unité : kilos soulevés (répétitions × charge),
 *   répétitions sans charge, secondes, mètres. On n'additionne jamais des
 *   kilos et des répétitions, ni des secondes et des mètres.
 * Une série invalidée ne compte nulle part ; une série corrigée compte telle
 * qu'elle est maintenant, puisque tout est recalculé à chaque lecture.
 */

export const KG_PER_LB = 0.45359237;

export type LoggedSet = {
  id: string;
  workoutId: string;
  /** Jour local de la séance (AAAA-MM-JJ). */
  day: string;
  startedAt: Date;
  exerciseId: string;
  exercisePosition: number;
  setNumber: number;
  targetUnit: TargetUnit;
  amount: number;
  load: number | null;
  loadUnit: LoadUnit;
  invalid: boolean;
};

export const toKg = (load: number, unit: LoadUnit) => (unit === "lb" ? load * KG_PER_LB : load);
/** Deux charges « égales » à 10 g près : 135 lb et 61,23 kg sont la même barre. */
const loadKey = (kg: number) => Math.round(kg * 100) / 100;

export type SessionVolume = {
  /** Kilos soulevés : répétitions × charge, séries chargées seulement. */
  kg: number | null;
  /** Répétitions sans charge (poids du corps sans lest). */
  reps: number | null;
  seconds: number | null;
  meters: number | null;
};

export type SessionPerformance = { workoutId: string; day: string; startedAt: Date; sets: LoggedSet[]; volume: SessionVolume };

export type LoadRecord = {
  kg: number;
  load: number;
  loadUnit: LoadUnit;
  amount: number;
  targetUnit: TargetUnit;
  day: string;
  workoutId: string;
};
export type RepsRecord = { kg: number | null; load: number | null; loadUnit: LoadUnit; reps: number; day: string; workoutId: string };
export type VolumeRecord = { unit: keyof SessionVolume; value: number; day: string; workoutId: string };

export type ExerciseSummary = {
  /** Séances avec au moins une série valide. */
  sessions: number;
  last: SessionPerformance | null;
  maxLoad: LoadRecord | null;
  /** À chaque charge (et sans charge), le plus de répétitions, de la plus lourde à la plus légère. */
  repsAtLoad: RepsRecord[];
  bestVolume: VolumeRecord[];
};

const sum = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) : null);

export function sessionVolume(sets: readonly LoggedSet[]): SessionVolume {
  const valid = sets.filter((s) => !s.invalid);
  const reps = valid.filter((s) => s.targetUnit === "reps");
  return {
    kg: sum(reps.filter((s) => s.load !== null && s.load > 0).map((s) => s.amount * toKg(s.load!, s.loadUnit))),
    reps: sum(reps.filter((s) => s.load === null || s.load === 0).map((s) => s.amount)),
    seconds: sum(valid.filter((s) => s.targetUnit === "seconds").map((s) => s.amount)),
    meters: sum(valid.filter((s) => s.targetUnit === "meters").map((s) => s.amount)),
  };
}

/** Les séances d'un exercice, de la plus ancienne à la plus récente (séries valides seulement). */
export function sessionsOf(sets: readonly LoggedSet[]): SessionPerformance[] {
  const byWorkout = new Map<string, LoggedSet[]>();
  for (const s of sets) {
    if (s.invalid) continue;
    byWorkout.set(s.workoutId, [...(byWorkout.get(s.workoutId) ?? []), s]);
  }
  return [...byWorkout.values()]
    .map((list) => {
      const ordered = [...list].sort((a, b) => a.setNumber - b.setNumber);
      return {
        workoutId: ordered[0]!.workoutId,
        day: ordered[0]!.day,
        startedAt: ordered[0]!.startedAt,
        sets: ordered,
        volume: sessionVolume(ordered),
      };
    })
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
}

/**
 * Le résumé d'un exercice. `beforeWorkout` : la séance en cours est écartée de
 * « la dernière fois » (on se compare à la précédente), mais compte pour les records.
 */
export function exerciseSummary(sets: readonly LoggedSet[], options: { beforeWorkout?: string } = {}): ExerciseSummary {
  const sessions = sessionsOf(sets);
  const previous = sessions.filter((s) => s.workoutId !== options.beforeWorkout);
  const valid = sessions.flatMap((s) => s.sets);

  let maxLoad: LoadRecord | null = null;
  for (const s of valid) {
    if (s.load === null || s.load === 0) continue;
    const kg = toKg(s.load, s.loadUnit);
    // À charge égale, le record le plus ancien reste : c'est celui qu'on a battu… ou pas encore.
    if (!maxLoad || loadKey(kg) > loadKey(maxLoad.kg)) {
      maxLoad = { kg, load: s.load, loadUnit: s.loadUnit, amount: s.amount, targetUnit: s.targetUnit, day: s.day, workoutId: s.workoutId };
    }
  }

  const byLoad = new Map<string, RepsRecord>();
  for (const s of valid) {
    if (s.targetUnit !== "reps") continue;
    const kg = s.load ? toKg(s.load, s.loadUnit) : null;
    const key = kg === null ? "none" : String(loadKey(kg));
    const best = byLoad.get(key);
    if (!best || s.amount > best.reps) {
      byLoad.set(key, { kg, load: s.load || null, loadUnit: s.loadUnit, reps: s.amount, day: s.day, workoutId: s.workoutId });
    }
  }
  const repsAtLoad = [...byLoad.values()].sort((a, b) => (b.kg ?? -1) - (a.kg ?? -1));

  const bestVolume: VolumeRecord[] = [];
  for (const unit of ["kg", "reps", "seconds", "meters"] as const) {
    let best: VolumeRecord | null = null;
    for (const session of sessions) {
      const value = session.volume[unit];
      if (value !== null && (!best || value > best.value)) best = { unit, value, day: session.day, workoutId: session.workoutId };
    }
    if (best) bestVolume.push(best);
  }

  return { sessions: sessions.length, last: previous.at(-1) ?? null, maxLoad, repsAtLoad, bestVolume };
}

const number = (n: number, digits = 2) => n.toLocaleString("fr-BE", { maximumFractionDigits: digits });

/** « 62,5 kg », « 135 lb (61,2 kg) » : une livre se dit aussi en kilos, pour comparer. */
export function formatLoadValue(load: number, unit: LoadUnit): string {
  return unit === "lb" ? `${number(load)} lb (${number(load * KG_PER_LB, 1)} kg)` : `${number(load)} kg`;
}

/** Une série : « 8 × 62,5 kg », « 12 au poids du corps », « 8 + 10 kg de lest », « 45 s », « 20 m × 24 kg ». */
export function formatSet(s: Pick<LoggedSet, "targetUnit" | "amount" | "load" | "loadUnit">, bodyweight: boolean): string {
  const amount = s.targetUnit === "seconds" ? `${s.amount} s` : s.targetUnit === "meters" ? `${s.amount} m` : String(s.amount);
  if (s.load === null || s.load === 0) return bodyweight && s.targetUnit === "reps" ? `${amount} au poids du corps` : amount;
  const load = `${number(s.load)} ${s.loadUnit}`;
  return bodyweight ? `${amount} + ${load} de lest` : `${amount} × ${load}`;
}

export function formatVolume(v: Pick<VolumeRecord, "unit" | "value">): string {
  switch (v.unit) {
    case "kg":
      return `${number(Math.round(v.value))} kg soulevés`;
    case "reps":
      return `${number(v.value)} répétitions sans charge`;
    case "seconds":
      return `${number(v.value)} s`;
    case "meters":
      return `${number(v.value)} m`;
  }
}

// ── Muscles travaillés récemment et séance suggérée ─────────────────────

export type MuscleWork = { day: string; name: string; primary: readonly Muscle[]; secondary: readonly Muscle[] };

/** Les muscles travaillés en principal sur les `days` derniers jours, avec le jour le plus récent et la séance. */
export function recentMuscles(work: readonly MuscleWork[], today: string, days = 2): Map<Muscle, { day: string; name: string }> {
  const since = addDays(today, -days);
  const recent = new Map<Muscle, { day: string; name: string }>();
  for (const w of [...work].sort((a, b) => b.day.localeCompare(a.day))) {
    if (w.day < since || w.day > today) continue;
    for (const m of w.primary) if (!recent.has(m)) recent.set(m, { day: w.day, name: w.name });
  }
  return recent;
}

const relativeDay = (day: string, today: string) =>
  day === today ? "aujourd'hui" : day === addDays(today, -1) ? "hier" : day === addDays(today, -2) ? "avant-hier" : `le ${day}`;

/**
 * Pourquoi cette séance, et ce qui a déjà été travaillé : la rotation dit
 * laquelle, l'historique dit si ses muscles principaux ont servi ces deux
 * derniers jours. Ce n'est pas un avis médical, seulement un rappel.
 */
export function explainSuggestion(input: {
  today: string;
  routineName: string;
  kind: "planned" | "next";
  lastDone: { name: string; day: string } | null;
  musclesOfRoutine: readonly Muscle[];
  recent: Map<Muscle, { day: string; name: string }>;
}): { why: string; overlap: string | null } {
  const after = input.lastDone
    ? `, la suivante après ${input.lastDone.name} (faite ${relativeDay(input.lastDone.day, input.today)})`
    : ", la première de la rotation";
  const why = `${input.kind === "planned" ? "Prévue aujourd'hui" : "Prochaine séance"} : ${input.routineName}${after}.`;
  const overlap = input.musclesOfRoutine.filter((m) => input.recent.has(m));
  if (!overlap.length) return { why, overlap: null };
  const parts = overlap.map((m) => {
    const r = input.recent.get(m)!;
    return `${MUSCLES[m]} (${relativeDay(r.day, input.today)}, ${r.name})`;
  });
  return { why, overlap: `Déjà travaillé récemment : ${parts.join(", ")}.` };
}
