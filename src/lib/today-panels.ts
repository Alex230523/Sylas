/**
 * Les panneaux « Tâches », « Qui attend quoi » et « Aujourd'hui, à savoir »
 * d'Aujourd'hui (plan unique 11) : l'âge d'une attente, sa couleur, et les
 * messages de relance préparés. Pur : rien n'est envoyé, le texte est
 * seulement proposé à Alex, qui le copie là où il écrit.
 */

/** L'âge d'une attente, court : « auj. », « 1 j », « 12 j ». */
export function ageLabel(days: number): string {
  return days <= 0 ? "auj." : `${days} j`;
}

/** La couleur de l'âge : orange à partir de `warning` jours, rouge à partir de `critical`. */
export function ageTone(days: number, warning: number, critical: number): "critical" | "warning" | undefined {
  if (days >= critical) return "critical";
  if (days >= warning) return "warning";
  return undefined;
}

const daysText = (days: number) => (days > 1 ? `${days} jours` : "un jour");

/** Relance d'une chose attendue (tâche « en attente de … ») : polie, courte, sans nom propre inventé. */
export function followUpText(input: { what: string; days: number }): string {
  const since = input.days > 0 ? `, dont je n'ai pas de nouvelles depuis ${daysText(input.days)}` : "";
  return `Bonjour,\n\nJe reviens vers vous au sujet de « ${input.what} »${since}. Où en êtes-vous ?\n\nMerci d'avance et bonne journée.`;
}

/** Rappel d'un objet prêté dont la date de retour est passée. Le prénom vient de la fiche du prêt, saisie par Alex. */
export function loanReminderText(input: { item: string; person: string; daysLate: number }): string {
  const first = input.person.trim().split(/\s+/)[0] ?? "";
  const late = input.daysLate > 0 ? ` (on avait dit il y a ${daysText(input.daysLate)})` : "";
  return `Salut${first ? ` ${first}` : ""},\n\nTu as encore « ${input.item} » que je t'ai prêté${late} ? Rends-le-moi quand ça t'arrange.\n\nMerci !`;
}
