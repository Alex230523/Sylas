import type { LoadUnit } from "./exercises";
import type { ReadinessLevel } from "./readiness";

/**
 * Conseil de charge pour la prochaine fois (30/12/2026, règle validée par Alex). Il part de ce qui a
 * déjà été fait, pour pousser un cran plus loin, et de la forme du jour, pour ne pas forcer un mauvais
 * jour. La règle est simple et se lit à l'écran ; aucune IA, aucun avis médical.
 *
 * - Premier passage : la charge de base, celle du modèle.
 * - Tout réussi deux séances de suite à la même charge : un cran de plus.
 * - Tout réussi une fois : encore une fois à cette charge.
 * - Presque réussi : même charge, pour finir toutes les répétitions.
 * - Deux séances ratées de suite à la même charge : un cran de moins.
 * - Forme moyenne : pas de hausse. Forme basse : pas de hausse et une série de moins.
 */
export const DEFAULT_STEP: Record<LoadUnit, number> = { kg: 2.5, lb: 5 };

/** Ce qui était visé : tant de séries d'au moins tant de répétitions, à cette charge de base. */
export type ProgressionTarget = { sets: number; amount: number | null; load: number | null; loadUnit: LoadUnit };

/** Une séance passée de l'exercice : ses séries valides, dans l'ordre. */
export type PastSession = { day: string; sets: { amount: number; load: number | null; loadUnit: LoadUnit }[] };

export type AdviceReason = "first" | "up" | "confirm" | "retry" | "down" | "no_load";

export type LoadAdvice = {
  sets: number;
  amount: number | null;
  load: number | null;
  loadUnit: LoadUnit;
  reason: AdviceReason;
  /** La forme du jour a retiré une série. */
  held: "none" | "one_set_less";
  /** La règle aurait monté la charge ; la forme du jour l'a retenue. */
  raiseHeld: boolean;
};

const round = (n: number) => Math.round(n * 100) / 100;

/** La charge de travail d'une séance : la plus lourde de ses séries. */
export function workingLoad(session: PastSession): number | null {
  const loads = session.sets.map((s) => s.load).filter((l): l is number => l !== null && l > 0);
  return loads.length ? Math.max(...loads) : null;
}

/** Réussie : autant de séries que visé, à la charge de travail, avec au moins les répétitions visées. */
export function succeeded(session: PastSession, target: ProgressionTarget): boolean {
  if (target.amount === null) return session.sets.length >= target.sets;
  const load = workingLoad(session);
  const full = session.sets.filter((s) => (load === null || (s.load ?? 0) >= load) && s.amount >= target.amount!);
  return full.length >= target.sets;
}

/**
 * Le conseil. `history` : les séances passées de l'exercice, de la plus ancienne à la plus récente,
 * sans celle en cours. `step` : le palier de l'exercice, dans l'unité de la charge (2,5 kg à défaut).
 */
export function adviseLoad(input: {
  target: ProgressionTarget;
  history: readonly PastSession[];
  step?: number | null;
  readiness?: ReadinessLevel | null;
}): LoadAdvice {
  const { target } = input;
  const last = input.history.at(-1);
  const before = input.history.at(-2);
  const lastLoad = last ? workingLoad(last) : null;
  const unit = last?.sets.find((s) => s.load !== null && s.load > 0)?.loadUnit ?? target.loadUnit;
  const step = input.step && input.step > 0 ? input.step : DEFAULT_STEP[unit];

  let load = target.load;
  let reason: AdviceReason = "first";
  if (last && lastLoad === null) {
    // Poids du corps sans lest : rien à charger, on vise les répétitions.
    load = null;
    reason = "no_load";
  } else if (last && lastLoad !== null) {
    const sameBefore = before !== undefined && workingLoad(before) === lastLoad;
    const ok = succeeded(last, target);
    if (ok && sameBefore && succeeded(before, target)) {
      load = round(lastLoad + step);
      reason = "up";
    } else if (ok) {
      load = lastLoad;
      reason = "confirm";
    } else if (sameBefore && !succeeded(before, target)) {
      load = round(Math.max(0, lastLoad - step));
      reason = "down";
    } else {
      load = lastLoad;
      reason = "retry";
    }
  } else if (target.load === null) {
    reason = "no_load";
  }

  let sets = target.sets;
  let held: LoadAdvice["held"] = "none";
  let raiseHeld = false;
  const level = input.readiness ?? "unknown";
  if (level === "fair" || level === "low") {
    if (reason === "up") {
      load = lastLoad;
      reason = "confirm";
      raiseHeld = true;
    }
    if (level === "low" && sets > 1) {
      sets -= 1;
      held = "one_set_less";
    }
  }
  return { sets, amount: target.amount, load, loadUnit: load === null ? target.loadUnit : unit, reason, held, raiseHeld };
}

const number = (n: number) => n.toLocaleString("fr-BE", { maximumFractionDigits: 2 });

/** « 4 × 10 à 42,5 kg », « 3 × 12 », « 4 séries à 40 kg ». */
export function formatAdvice(a: LoadAdvice): string {
  const count = a.amount === null ? `${a.sets} série${a.sets > 1 ? "s" : ""}` : `${a.sets} × ${number(a.amount)}`;
  return a.load === null ? count : `${count} à ${number(a.load)} ${a.loadUnit}`;
}

/** Pourquoi ce conseil, en une phrase. */
export function explainAdvice(a: LoadAdvice): string {
  const why: Record<AdviceReason, string> = {
    first: a.load === null ? "Premier passage : pas de charge de base écrite dans la séance." : "Premier passage : ta charge de base.",
    up: "Tout réussi deux séances de suite : un cran de plus.",
    confirm: "Tout réussi la dernière fois : encore une fois à cette charge avant de monter.",
    retry: "Presque réussi la dernière fois : même charge, pour finir toutes les répétitions.",
    down: "Deux séances sans tout réussir : un cran de moins, puis on remonte.",
    no_load: "Sans charge : vise toutes les répétitions.",
  };
  const base = a.raiseHeld ? "Tout réussi deux séances de suite." : why[a.reason];
  const form = a.raiseHeld
    ? a.held === "one_set_less"
      ? " Forme du jour basse : pas de hausse, et une série de moins."
      : " Forme du jour moyenne : pas de hausse aujourd'hui."
    : a.held === "one_set_less"
      ? " Forme du jour basse : une série de moins."
      : "";
  return `${base}${form}`;
}
