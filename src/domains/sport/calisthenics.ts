import { daysBetween } from "../../lib/time";
import type { Skill } from "./plan";

/**
 * Calisthénie (29/12/2026) : une activité à part dans Sport, ni course ni salle. Tout ce qui se calcule sans la
 * base : l'avancement d'une figure dans ses étapes, et le conseil de la semaine.
 *
 * Le conseil suit des règles locales, sans IA et sans mesure de santé : il ne lit que les figures, leurs étapes
 * datées et les jours des séances de calisthénie. Chaque phrase dit sur quoi elle s'appuie.
 */
export type SkillProgress = {
  id: string;
  name: string;
  /** Étapes maîtrisées, sur le total. */
  done: number;
  total: number;
  complete: boolean;
  /** Dernière étape maîtrisée et étape à travailler ; null s'il n'y en a pas. */
  current: string | null;
  next: string | null;
  /** Jour de la dernière étape franchie, et son ancienneté. */
  lastOn: string | null;
  daysSince: number | null;
};

export function skillProgress(skill: Skill, today: string): SkillProgress {
  const done = Math.min(skill.steps.length, Math.max(0, skill.currentStep + 1));
  const dates = Object.entries(skill.reached)
    .filter(([step]) => Number(step) <= skill.currentStep)
    .map(([, on]) => on)
    .sort();
  const lastOn = dates.at(-1) ?? null;
  return {
    id: skill.id,
    name: skill.name,
    done,
    total: skill.steps.length,
    complete: done >= skill.steps.length,
    current: done > 0 ? (skill.steps[done - 1] ?? null) : null,
    next: skill.steps[done] ?? null,
    lastOn,
    daysSince: lastOn ? daysBetween(lastOn, today) : null,
  };
}

export type CalisthenicsAdvice = {
  /** La figure à mettre en avant cette semaine : celle qui avance le moins. */
  focus: SkillProgress | null;
  /** Le contenu proposé pour la séance, l'accent d'abord. */
  work: { skillId: string; name: string; step: string; focus: boolean }[];
  /** Pourquoi : une phrase par constat. */
  reasons: string[];
  sessions28: number;
  lastSessionDays: number | null;
};

/** Au-delà, on conseille de reprendre par l'étape déjà maîtrisée. */
export const RESTART_AFTER_DAYS = 14;

/**
 * Le conseil de la semaine. `sessionDays` : les jours (AAAA-MM-JJ) des séances de calisthénie faites.
 * L'accent va à la figure non terminée dont la dernière étape franchie est la plus ancienne ; une figure jamais
 * avancée passe avant toutes, la moins avancée d'abord.
 */
export function calisthenicsAdvice(skills: readonly Skill[], sessionDays: readonly string[], today: string): CalisthenicsAdvice {
  const progress = skills.map((s) => skillProgress(s, today));
  const open = progress.filter((p) => !p.complete);
  const done = sessionDays.filter((d) => d <= today).sort();
  const last = done.at(-1) ?? null;
  const lastSessionDays = last ? daysBetween(last, today) : null;
  const sessions28 = done.filter((d) => daysBetween(d, today) < 28).length;
  const reasons: string[] = [];

  const ranked = [...open].sort((a, b) => {
    // Jamais avancée : avant toutes. Sinon la plus ancienne étape franchie d'abord.
    if ((a.daysSince === null) !== (b.daysSince === null)) return a.daysSince === null ? -1 : 1;
    if (a.daysSince !== null && b.daysSince !== null && a.daysSince !== b.daysSince) return b.daysSince - a.daysSince;
    return a.done / a.total - b.done / b.total;
  });
  const focus = ranked[0] ?? null;

  if (skills.length === 0) reasons.push("Aucune figure suivie : ajoute celles que tu travailles, avec leurs étapes.");
  else if (!focus) reasons.push("Toutes tes figures sont au bout de leurs étapes : ajoute une étape ou une nouvelle figure.");
  else if (focus.daysSince === null) reasons.push(`Accent sur ${focus.name} : aucune étape franchie pour l'instant.`);
  else if (open.length === 1) reasons.push(`Accent sur ${focus.name} : c'est ta seule figure en cours.`);
  else {
    const since = focus.daysSince === 0 ? "aujourd'hui" : `il y a ${focus.daysSince} jour${focus.daysSince > 1 ? "s" : ""}`;
    reasons.push(`Accent sur ${focus.name} : c'est la figure qui n'a plus avancé depuis le plus longtemps (dernière étape ${since}).`);
  }

  const restart = lastSessionDays === null || lastSessionDays > RESTART_AFTER_DAYS;
  if (skills.length > 0) {
    if (lastSessionDays === null) reasons.push("Aucune séance de calisthénie enregistrée : commence par l'étape que tu maîtrises déjà.");
    else if (restart)
      reasons.push(`Dernière séance il y a ${lastSessionDays} jours : reprends par l'étape maîtrisée avant de viser la suivante.`);
    else reasons.push(`${sessions28} séance${sessions28 > 1 ? "s" : ""} sur les 28 derniers jours.`);
  }

  const work = ranked.map((p) => ({
    skillId: p.id,
    name: p.name,
    // À la reprise, on rejoue d'abord ce qui est acquis ; sinon on vise l'étape suivante.
    step: restart && p.current ? `${p.current}, puis ${p.next}` : (p.next ?? ""),
    focus: p.id === focus?.id,
  }));
  return { focus, work, reasons, sessions28, lastSessionDays };
}
