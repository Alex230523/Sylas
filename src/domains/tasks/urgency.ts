import { daysBetween } from "../../lib/time";

/**
 * Urgence d'une tâche = importance × facteur de temps (cahier des charges
 * « Tâches » : « urgence calculée, échéance × importance »).
 *
 * Calcul pur, refait à chaque affichage : l'urgence change avec les jours
 * sans que rien ne soit réécrit en base. Le barème est documenté dans
 * docs/cahier-des-charges/taches.md ; le modifier ici ET là-bas.
 */
export const IMPORTANCE_WEIGHT: Record<number, number> = { 1: 1, 2: 2, 3: 3.5, 4: 5 };

export type UrgencyLevel = "basse" | "moyenne" | "haute" | "critique";

export type UrgencyInput = {
  importance: number;
  dueOn: string | null;
  plannedOn?: string | null;
  status: string;
};

/** Facteur de temps : grandit à l'approche de l'échéance, encore plus en retard. */
export function timeFactor(daysLeft: number | null, plannedToday = false): number {
  if (daysLeft === null) return plannedToday ? 2.5 : 1;
  // En retard : de 4 à 6,1 (plafonné à deux semaines de retard).
  if (daysLeft < 0) return 4 + Math.min(-daysLeft, 14) * 0.15;
  if (daysLeft === 0) return 4;
  if (daysLeft === 1) return 3;
  if (daysLeft <= 3) return 2.5;
  if (daysLeft <= 7) return 2;
  if (daysLeft <= 14) return 1.5;
  return plannedToday ? 2.5 : 1;
}

export function urgencyScore(task: UrgencyInput, today: string): number {
  if (task.status === "done" || task.status === "cancelled") return 0;
  const daysLeft = task.dueOn ? daysBetween(today, task.dueOn) : null;
  const plannedToday = Boolean(task.plannedOn && task.plannedOn <= today);
  const score = (IMPORTANCE_WEIGHT[task.importance] ?? 2) * timeFactor(daysLeft, plannedToday);
  // Une tâche « un jour peut-être » ou en attente d'un tiers ne presse pas Alex lui-même.
  const damped = task.status === "someday" ? score * 0.25 : task.status === "waiting" ? score * 0.5 : score;
  return Math.round(damped * 10) / 10;
}

export function urgencyLevel(score: number): UrgencyLevel {
  if (score >= 12) return "critique";
  if (score >= 7) return "haute";
  if (score >= 4) return "moyenne";
  return "basse";
}
