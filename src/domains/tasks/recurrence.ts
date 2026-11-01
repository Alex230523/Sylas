import ICAL from "ical.js";
import { parseRecurrence } from "./recurrence-rules";

/**
 * Prochaine date d'une récurrence, avec le moteur RRULE d'ical.js (le même
 * que pour l'agenda : un seul calcul des répétitions dans SYLAS).
 *
 * Les dates sont des dates locales AAAA-MM-JJ (la tâche « tous les lundis »
 * tombe un lundi à Bruxelles, quelle que soit l'heure du serveur).
 */

/** Garde-fou : une règle quotidienne partie d'il y a 20 ans reste sous cette borne. */
const MAX_STEPS = 10_000;

/**
 * Première occurrence strictement après `after`, pour une série qui commence
 * le `anchor`. `null` si la règle n'est pas prise en charge.
 */
export function nextOccurrence(rule: string, anchor: string, after: string): string | null {
  const recurrence = parseRecurrence(rule);
  if (!recurrence) return null;
  if (recurrence.freq === "MONTHLY" || recurrence.freq === "YEARLY") {
    // La RFC saute les mois sans 31 (ou les années sans 29 février) ; pour une tâche, Alex attend
    // plutôt le dernier jour du mois : « chaque mois » depuis le 31 janvier → 28 février, 31 mars…
    const months = recurrence.interval * (recurrence.freq === "MONTHLY" ? 1 : 12);
    const [y, m, d] = anchor.split("-").map(Number) as [number, number, number];
    for (let k = 0; k < MAX_STEPS; k++) {
      const candidate = addMonthsClamped(y, m, d, k * months);
      if (candidate > after) return candidate;
    }
    return null;
  }
  const start = ICAL.Time.fromDateString(anchor);
  const iterator = ICAL.Recur.fromString(rule).iterator(start);
  for (let step = 0; step < MAX_STEPS; step++) {
    const next = iterator.next();
    if (!next) return null;
    const value = next.toString().slice(0, 10);
    if (value > after) return value;
  }
  return null;
}

function addMonthsClamped(year: number, month: number, day: number, add: number): string {
  const total = year * 12 + (month - 1) + add;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/** Première occurrence le `from` ou après (échéances récurrentes : l'échéance du jour compte). */
export function occurrenceOnOrAfter(rule: string, anchor: string, from: string): string | null {
  if (anchor >= from) return parseRecurrence(rule) ? anchor : null;
  // « Strictement après la veille » = « le jour même ou après ».
  const day = new Date(`${from}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return nextOccurrence(rule, anchor, day.toISOString().slice(0, 10));
}

/**
 * Échéance de la tâche suivante quand une tâche récurrente est faite :
 * - `due` (calendrier fixe) : la série garde son rythme, mais on saute les
 *   dates déjà passées (une tâche quotidienne en retard de 5 jours ne laisse
 *   pas 5 copies en retard) ;
 * - `completion` : le rythme repart du jour où la tâche est faite (« arroser
 *   les plantes 7 jours après le dernier arrosage »).
 */
export function nextDueDate(rule: string, basis: "due" | "completion", dueOn: string | null, today: string): string | null {
  if (basis === "completion" || !dueOn) return nextOccurrence(rule, today, today);
  return nextOccurrence(rule, dueOn, dueOn > today ? dueOn : today);
}
