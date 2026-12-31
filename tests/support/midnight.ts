import { localDate, zonedTimeToInstant } from "../../src/lib/time";

/**
 * Le passage de minuit (heure de Bruxelles) pendant la suite de bout en bout (31/12/2026). Plusieurs fichiers
 * calculent « aujourd'hui » une fois au départ, et le serveur le recalcule à chaque page : un passage qui
 * traverse minuit échoue sans qu'il y ait de défaut (vu sur `main` : « plan 27 » à 23 h 59). Plutôt que de
 * réécrire chaque fichier, le lanceur attend que minuit soit passé quand il tomberait pendant le passage.
 */

/** Durée prévue d'un passage complet, avec de la marge (35 minutes sur la CI, 45 en local). */
export const RUN_MINUTES = 55;
/** On repart un peu après minuit : le serveur et les tests voient alors le même jour dès la première page. */
export const AFTER_MIDNIGHT_MS = 2 * 60_000;

/** Millisecondes à attendre avant de lancer la suite : 0 si minuit ne tombe pas dans les `RUN_MINUTES` qui viennent. */
export function waitBeforeMidnight(now: Date, runMinutes = RUN_MINUTES): number {
  const tomorrow = new Date(zonedTimeToInstant(localDate(now), "12:00").getTime() + 24 * 3_600_000);
  const midnight = zonedTimeToInstant(localDate(tomorrow), "00:00");
  const untilMidnight = midnight.getTime() - now.getTime();
  return untilMidnight <= runMinutes * 60_000 ? untilMidnight + AFTER_MIDNIGHT_MS : 0;
}
