/**
 * Passages à la salle (30/12/2026). Pur : l'écran s'en sert aussi.
 *
 * L'automatisation de l'iPhone prévient SYLAS à chaque ouverture de l'application de la salle. Le premier
 * passage ouvre la séance ; les suivants disent combien de temps Alex y est resté. Ce n'est qu'une estimation :
 * la montre, quand elle envoie la séance, garde le dernier mot.
 */

/** Deux passages à moins de 2 minutes n'en font qu'un : une automatisation se déclenche parfois deux fois. */
export const CHECKIN_MIN_GAP_SECONDS = 120;

export type VisitEstimate = {
  /** Nombre de passages reçus, le premier compris. */
  checkins: number;
  /** Durée proposée, arrondie à 5 minutes. */
  minutes: number;
  /** Marge de l'estimation, en minutes : un demi-intervalle moyen. */
  marginMinutes: number;
};

const roundTo5 = (minutes: number) => Math.max(5, Math.round(minutes / 5) * 5);

/**
 * Durée estimée d'une visite d'après ses passages. Il en faut deux : un seul passage ne dit rien du départ.
 * On part du temps entre le premier et le dernier passage, et on ajoute un demi-intervalle moyen : après le
 * dernier passage, Alex reste encore un peu, en moyenne la moitié du temps qui sépare deux passages.
 */
export function estimateVisit(times: readonly Date[]): VisitEstimate | null {
  const sorted = [...times].sort((a, b) => a.getTime() - b.getTime());
  if (sorted.length < 2) return null;
  const spanMinutes = (sorted[sorted.length - 1]!.getTime() - sorted[0]!.getTime()) / 60_000;
  if (spanMinutes < 5) return null;
  const half = spanMinutes / (sorted.length - 1) / 2;
  const marginMinutes = roundTo5(half);
  return { checkins: sorted.length, minutes: Math.min(600, roundTo5(spanMinutes + half)), marginMinutes };
}

/** « 1 h 35 », « 45 min » : la durée telle qu'on la dit. */
export function spokenMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
