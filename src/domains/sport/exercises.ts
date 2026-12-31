/**
 * Bibliothèque d'exercices (plan unique 40), fonctions pures : muscles,
 * équipement, unités, et l'écriture d'une ligne de séance type
 * (« 4 × 8–10 · 60 kg · repos 2 min »). Les codes sont ceux de la base.
 */

export const MUSCLES = {
  chest: "Pectoraux",
  back: "Dos",
  shoulders: "Épaules",
  traps: "Trapèzes",
  biceps: "Biceps",
  triceps: "Triceps",
  forearms: "Avant-bras",
  abs: "Abdominaux",
  obliques: "Obliques",
  lower_back: "Lombaires",
  glutes: "Fessiers",
  quads: "Quadriceps",
  hamstrings: "Ischio-jambiers",
  calves: "Mollets",
  adductors: "Adducteurs",
} as const;
export type Muscle = keyof typeof MUSCLES;
export const MUSCLE_IDS = Object.keys(MUSCLES) as [Muscle, ...Muscle[]];

export const EQUIPMENT = {
  bodyweight: "Poids du corps",
  barbell: "Barre",
  dumbbell: "Haltères",
  kettlebell: "Kettlebell",
  machine: "Machine guidée",
  cable: "Poulie",
  band: "Élastique",
  pullup_bar: "Barre de traction",
  rings: "Anneaux",
  other: "Autre",
} as const;
export type ExerciseEquipment = keyof typeof EQUIPMENT;
export const EQUIPMENT_IDS = Object.keys(EQUIPMENT) as [ExerciseEquipment, ...ExerciseEquipment[]];

/** Ce que compte la cible d'une série : des répétitions, des secondes (gainage), des mètres (marche du fermier). */
export const TARGET_UNITS = { reps: "répétitions", seconds: "secondes", meters: "mètres" } as const;
export type TargetUnit = keyof typeof TARGET_UNITS;
export const TARGET_UNIT_IDS = Object.keys(TARGET_UNITS) as [TargetUnit, ...TargetUnit[]];

export const LOAD_UNITS = ["kg", "lb"] as const;
export type LoadUnit = (typeof LOAD_UNITS)[number];

/** Un exercice au poids du corps : sa charge est un lest ajouté, et son absence veut dire « sans lest ». */
export const isBodyweight = (equipment: ExerciseEquipment) => equipment === "bodyweight";

export function exerciseLabel(e: { name: string; variant: string | null }): string {
  return e.variant ? `${e.name} (${e.variant})` : e.name;
}

/** Une ligne de séance type, telle qu'elle est gardée dans le modèle et dans l'instantané. */
export type PrescribedExercise = {
  exerciseId: string;
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
  sets: number;
  targetUnit: TargetUnit;
  targetMin: number | null;
  targetMax: number | null;
  load: number | null;
  loadUnit: LoadUnit;
  restSeconds: number | null;
  instructions: string | null;
  /** En superset avec l'exercice précédent (31/12/2026) ; absent des instantanés plus anciens. */
  supersetWithPrevious?: boolean;
};

const number = (n: number) => n.toLocaleString("fr-BE", { maximumFractionDigits: 2 });

function target(p: Pick<PrescribedExercise, "targetUnit" | "targetMin" | "targetMax">): string | null {
  if (p.targetMin === null && p.targetMax === null) return null;
  const range =
    p.targetMin !== null && p.targetMax !== null && p.targetMax !== p.targetMin
      ? `${number(p.targetMin)}–${number(p.targetMax)}`
      : number((p.targetMin ?? p.targetMax)!);
  return p.targetUnit === "seconds" ? `${range} s` : p.targetUnit === "meters" ? `${range} m` : range;
}

/** « 1 min 30 », « 45 s », « 2 min ». */
export function formatRest(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} min ${String(rest).padStart(2, "0")}` : `${minutes} min`;
}

/** La charge dite comme on la lit en salle ; une charge absente n'est pas « 0 kg ». */
export function formatLoad(p: Pick<PrescribedExercise, "equipment" | "load" | "loadUnit">): string | null {
  if (isBodyweight(p.equipment)) return p.load ? `poids du corps + ${number(p.load)} ${p.loadUnit}` : "poids du corps";
  return p.load === null ? null : `${number(p.load)} ${p.loadUnit}`;
}

/** « 4 × 8–10 · 60 kg · repos 2 min » (sans le nom de l'exercice). */
export function formatPrescription(p: PrescribedExercise): string {
  const t = target(p);
  return [
    t ? `${p.sets} × ${t}` : `${p.sets} série${p.sets > 1 ? "s" : ""}`,
    formatLoad(p),
    p.restSeconds !== null ? `repos ${formatRest(p.restSeconds)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** L'exercice avec lequel celui-ci s'enchaîne : le précédent, si la ligne est marquée superset. */
export function supersetPartner<T extends { supersetWithPrevious?: boolean }>(exercises: readonly T[], index: number): T | null {
  return index > 0 && exercises[index]?.supersetWithPrevious ? exercises[index - 1]! : null;
}

/** Les lignes d'une séance type en texte, pour la fiche du jour et le cockpit ; un superset se lit « ↔ ». */
export function prescriptionText(exercises: readonly PrescribedExercise[]): string {
  return exercises.map((e, i) => `${supersetPartner(exercises, i) ? "↔ " : ""}${exerciseLabel(e)} — ${formatPrescription(e)}`).join("\n");
}

/**
 * Une charge saisie en salle : « 62,5 », « 62.5 », vide. Le champ du
 * navigateur rend déjà un nombre, mais le brouillon gardé hors ligne et les
 * imports passent par du texte.
 */
export function parseDecimal(value: string): number | null {
  const cleaned = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}
