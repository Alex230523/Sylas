import { isLocalDate } from "../../lib/time";
import { parseQuickAdd, type QuickAddOption } from "../tasks/quick-add";

/**
 * Un rendez-vous tapé dans la capture d'Aujourd'hui (plan unique 09) :
 * « Dentiste jeudi 14h30 ~45min #perso » → titre, jour, heure, durée,
 * casquette, par la même analyse que la saisie rapide des tâches. Rien ne part
 * sans l'aperçu : chaque champ reste modifiable, et ce qui est ambigu est dit
 * (jour non précisé, jour vague, date en chiffres, heure absente, jour passé,
 * casquette inconnue) plutôt que deviné en silence.
 *
 * Fonction pure : le navigateur l'appelle pendant la frappe ; le serveur ne
 * reçoit que les champs de l'aperçu, revérifiés par `eventInputSchema`.
 */
export type AppointmentDraft = {
  title: string;
  date: string;
  /** « HH:MM », ou null : l'heure reste à préciser (ou journée entière). */
  time: string | null;
  durationMinutes: number;
  contextId: string | null;
  /** Ce qui demande une confirmation, en clair ; vide quand tout est net. */
  doubts: string[];
};

export const DEFAULT_APPOINTMENT_MINUTES = 60;

const VAGUE = /\b(?:la\s+)?semaine\s+prochaine\b|\bfin\s+du\s+mois\b|\bdans\s+\d+\s+(?:semaines?|mois)\b/i;
const NUMERIC_DATE = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/;
const UNKNOWN_TAG = /(^|\s)#([\p{L}\d-]+)/u;

const DAY_FMT = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const sayDay = (date: string) => DAY_FMT.format(new Date(`${date}T12:00:00Z`));

export function appointmentDraft(text: string, options: { today: string; contexts?: QuickAddOption[] }): AppointmentDraft {
  const parsed = parseQuickAdd(text, { today: options.today, contexts: options.contexts });
  const doubts: string[] = [];
  const date = parsed.dueOn && isLocalDate(parsed.dueOn) ? parsed.dueOn : options.today;
  if (!parsed.dueOn) doubts.push("Jour non précisé : aujourd'hui, à confirmer.");
  else if (VAGUE.test(text)) doubts.push(`Jour vague : ${sayDay(date)} proposé, à confirmer.`);
  const numeric = NUMERIC_DATE.exec(text);
  // « 3/4 » se lit jour/mois en Belgique : on le dit, au cas où c'était le 4 mars.
  if (parsed.dueOn && numeric && Number(numeric[1]) <= 12 && Number(numeric[2]) <= 12 && numeric[1] !== numeric[2]) {
    doubts.push(`« ${numeric[0]} » lu comme le ${sayDay(date)}.`);
  }
  if (date < options.today) doubts.push("Ce jour est déjà passé.");
  if (!parsed.dueTime) doubts.push("Heure à préciser (ou journée entière).");
  // Un « #mot » resté dans le titre n'est pas une casquette connue : il n'est pas perdu, mais il ne range rien.
  const tag = UNKNOWN_TAG.exec(parsed.title);
  if (tag) doubts.push(`« #${tag[2]} » n'est pas une casquette : il reste dans le titre.`);
  return {
    title: parsed.title,
    date,
    time: parsed.dueTime ?? null,
    durationMinutes: parsed.estimateMinutes ?? DEFAULT_APPOINTMENT_MINUTES,
    contextId: parsed.contextId ?? null,
    doubts,
  };
}
