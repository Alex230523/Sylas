import { daysBetween } from "../../lib/time";
import { contactDueOn } from "./format";
import { LEVEL_LABEL, type Level } from "./network-proximity";

/**
 * Relations à entretenir (Communication V7, étape 10C, C12) : règles pures, partagées avec l'écran (la lecture est dans `touch.ts`).
 *
 * Le rythme est `crm_people.keep_in_touch_days`, et lui seul : absent, la personne n'a AUCUN rappel. SYLAS peut
 * proposer un rythme avec son motif ; c'est Alex qui l'active. Maintenir un lien n'est pas attendre une réponse :
 * quand un mail suivi attend déjà cette personne, sa relance suffit et ce rappel-ci se tait.
 * Rien d'ici n'entre dans le calcul de la proximité : un rappel ignoré n'éloigne personne.
 */
export const RESET_ON = {
  any: "un échange ou une rencontre",
  exchange: "un échange (mail, message, appel)",
  encounter: "une rencontre confirmée",
} as const;
export type ResetOn = keyof typeof RESET_ON;
export const CADENCES = [14, 30, 60, 90, 180, 365] as const;
/** Lu par la fiche (rendue par le serveur) et par la carte du rappel (navigateur) : le texte vit donc ici, pas dans la carte. */
export const cadenceLabel = (days: number) =>
  days % 365 === 0 ? (days === 365 ? "une fois par an" : `tous les ${days / 365} ans`) : `tous les ${days} jours`;

export type Contacts = { lastExchange: Date | null; lastEncounter: Date | null; lastAny: Date | null };
export type TouchState = "due" | "waiting" | "snoozed" | "paused";

export const latest = (...dates: (Date | null)[]) =>
  dates.reduce<Date | null>((best, d) => (d && (!best || d.getTime() > best.getTime()) ? d : best), null);

export function baseline(resetOn: ResetOn, c: Contacts): Date | null {
  return resetOn === "exchange" ? c.lastExchange : resetOn === "encounter" ? c.lastEncounter : c.lastAny;
}

/** L'échéance d'une personne suivie : dernier contact + rythme, ou la date de report si elle est plus tardive. */
export function touchDue(input: {
  days: number;
  last: string | null;
  since: string;
  snoozedUntil: string | null;
  pausedOn: string | null;
}): string | null {
  if (input.pausedOn) return null;
  const due = contactDueOn(input.last, input.days, input.since)!;
  return input.snoozedUntil && input.snoozedUntil > due ? input.snoozedUntil : due;
}

const nearest = (days: number) =>
  CADENCES.reduce((best, c) => (Math.abs(c - days) < Math.abs(best - days) ? c : best), CADENCES[0] as number);
const BY_LEVEL: Record<Level, number> = { 1: 14, 2: 30, 3: 90, 4: 180, 5: 365 };

/** Un rythme proposé et son motif : l'habitude observée si elle existe, sinon la place dans « Mon réseau ». */
export function suggestCadence(input: { level: Level | null; exchangeDays: string[] }): { days: number; reason: string } {
  const days = [...new Set(input.exchangeDays)].sort();
  if (days.length >= 4) {
    const gaps = days
      .slice(1)
      .map((d, i) => daysBetween(days[i]!, d))
      .sort((a, b) => a - b);
    const median = gaps[Math.floor(gaps.length / 2)]!;
    return {
      days: nearest(median),
      reason: `Sur un an, vous échangez d'habitude tous les ${median} jour${median > 1 ? "s" : ""} environ (${days.length} jours avec un échange).`,
    };
  }
  if (input.level) return { days: BY_LEVEL[input.level], reason: `Place dans « Mon réseau » : ${LEVEL_LABEL[input.level]}.` };
  return { days: 90, reason: "Trop peu d'échanges connus pour lire une habitude : un rythme de départ, à ajuster." };
}

export type Touch = {
  personId: string;
  name: string;
  contextId: string | null;
  days: number;
  resetOn: ResetOn;
  reason: string | null;
  lastExchange: Date | null;
  lastEncounter: Date | null;
  dueOn: string | null;
  snoozedUntil: string | null;
  state: TouchState;
  /** Un mail suivi attend déjà une réponse de cette personne : sa relance suffit, pas de second rappel. */
  awaitingReply: { followupId: string; subject: string } | null;
};

export type TouchSuggestion = {
  personId: string;
  name: string;
  days: number;
  reason: string;
  lastExchange: Date | null;
  lastEncounter: Date | null;
};
