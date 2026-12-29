/**
 * Apprendre (ADR 0075) : libellés et calculs purs d'un apprentissage.
 */
export const LEARNING_KINDS = { skill: "Compétence", domain: "Domaine de connaissance" } as const;
export type LearningKind = keyof typeof LEARNING_KINDS;
export const LEARNING_KIND_IDS = Object.keys(LEARNING_KINDS) as [LearningKind, ...LearningKind[]];

export const LEARNING_STAGES = {
  wish: "À apprendre un jour",
  active: "En cours",
  paused: "En pause",
  done: "Acquis",
  dropped: "Abandonné",
} as const;
export type LearningStage = keyof typeof LEARNING_STAGES;
export const LEARNING_STAGE_IDS = Object.keys(LEARNING_STAGES) as [LearningStage, ...LearningStage[]];

/** « 1 h 30 », « 45 min », « 12 h ». */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, "0")}`;
}

/**
 * Part atteinte d'un apprentissage, 0 à 100 : le temps passé sur la durée
 * visée quand il y en a une ; sinon les étapes cochées du plan ; sinon rien à
 * mesurer (`null`).
 */
export function learningPercent(g: { targetHours: number | null; minutes: number; stepsDone: number; stepsTotal: number }): number | null {
  if (g.targetHours) return Math.min(100, Math.round((g.minutes / (g.targetHours * 60)) * 100));
  if (g.stepsTotal > 0) return Math.round((g.stepsDone / g.stepsTotal) * 100);
  return null;
}

/** Ce qui se lit d'un coup d'œil : le temps (et la durée visée), puis le plan. */
export function learningDetail(g: { targetHours: number | null; minutes: number; stepsDone: number; stepsTotal: number }): string {
  const time = g.targetHours ? `${formatMinutes(g.minutes)} sur ${formatMinutes(g.targetHours * 60)}` : formatMinutes(g.minutes);
  return g.stepsTotal > 0 ? `${time} · ${g.stepsDone} sur ${g.stepsTotal} étape${g.stepsTotal > 1 ? "s" : ""}` : time;
}
