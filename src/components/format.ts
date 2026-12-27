import { isLocalDate, isLocalTime, zonedParts, zonedTimeToInstant } from "@/lib/time";

/**
 * Formats d'affichage partagés (dates et heures en français, fuseau de Bruxelles).
 * Utilisables côté serveur comme côté navigateur.
 *
 * Aucun écran ne formate une heure sans passer par ici : un `Intl.DateTimeFormat`
 * sans fuseau prend celui de l'appareil, et l'heure affichée change dès qu'Alex
 * ouvre SYLAS depuis un autre pays (ou que le serveur rend la page en UTC).
 */
const TIME_ZONE = "Europe/Brussels";

export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  return new Intl.DateTimeFormat("fr-BE", { dateStyle: "short", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(date));
}

export function formatTime(date: Date | string): string {
  return new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE }).format(new Date(date));
}

export function formatLongDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-BE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: TIME_ZONE,
  }).format(date);
}

const DAY_TIME = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

/** « lun. 2 nov., 14:30 » : un moment précis, à Bruxelles. */
export function formatDayTime(date: Date | string): string {
  return DAY_TIME.format(new Date(date));
}

const LONG_DATE_TIME = new Intl.DateTimeFormat("fr-BE", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

/** « 20 décembre à 14:05 », à Bruxelles. */
export function formatLongDateTime(date: Date | string): string {
  return LONG_DATE_TIME.format(new Date(date));
}

const two = (n: number) => String(n).padStart(2, "0");

/**
 * Valeur d'un champ `datetime-local` pour un instant : l'heure murale de
 * Bruxelles, comme partout dans SYLAS. Le champ n'a pas de fuseau ; lui donner
 * l'heure de l'appareil ferait enregistrer un autre instant que celui affiché
 * à côté dès que l'appareil n'est pas réglé sur Bruxelles.
 */
export function toDateTimeInput(date: Date, withSeconds = false): string {
  const p = zonedParts(date, TIME_ZONE);
  const base = `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`;
  return withSeconds ? `${base}:${two(p.second)}` : base;
}

/** L'instant d'une valeur de champ `datetime-local` lue comme une heure de Bruxelles ; `null` si elle est incomplète. */
export function fromDateTimeInput(value: string): Date | null {
  const [date, time] = value.split("T");
  if (!date || !time || !isLocalDate(date) || !isLocalTime(time)) return null;
  return zonedTimeToInstant(date, time, TIME_ZONE);
}

/** « il y a 5 min », « il y a 3 h », « il y a 2 j ». */
export function formatAgo(date: Date | string | null | undefined, now = new Date()): string {
  if (!date) return "jamais";
  const seconds = Math.round((now.getTime() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return "à l'instant";
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `il y a ${Math.floor(seconds / 3600)} h`;
  return `il y a ${Math.floor(seconds / 86_400)} j`;
}

/** Salutation selon l'heure à Bruxelles. */
export function greeting(now = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("fr-BE", { hour: "numeric", hourCycle: "h23", timeZone: TIME_ZONE }).format(now));
  if (hour < 5) return "Bonne nuit";
  if (hour < 18) return "Bonjour";
  return "Bonsoir";
}

// ── Lot 1 : tâches et agenda ───────────────────────────────────────────────

const DAY_LABEL = new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const DAY_LONG = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** « lun. 2 nov. » pour une date locale AAAA-MM-JJ. */
export function formatDay(date: string): string {
  return DAY_LABEL.format(new Date(`${date}T12:00:00Z`));
}

const DAY_YEAR = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** « 15 mars 2026 » : pour une liste qui couvre plusieurs années. */
export function formatDayYear(date: string): string {
  return DAY_YEAR.format(new Date(`${date}T12:00:00Z`));
}

const DAY_SHORT = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "UTC" });

/** « 2 nov. » pour une date locale AAAA-MM-JJ. */
export function formatShortDay(date: string): string {
  return DAY_SHORT.format(new Date(`${date}T12:00:00Z`));
}

/** « lundi 2 novembre ». */
export function formatDayLong(date: string): string {
  return DAY_LONG.format(new Date(`${date}T12:00:00Z`));
}

/** Différence en jours entre deux dates locales (sans dépendre du fuseau du navigateur). */
function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

export type DueTone = "late" | "today" | "soon" | "later";

/** Échéance lisible : « En retard (3 j) », « Aujourd'hui 14:00 », « Demain », « ven. 6 nov. ». */
export function formatDue(dueOn: string, dueTime: string | null, today: string): { label: string; tone: DueTone } {
  const diff = dayDiff(today, dueOn);
  const time = dueTime ? ` ${dueTime}` : "";
  if (diff < 0) return { label: `En retard (${-diff} j)`, tone: "late" };
  if (diff === 0) return { label: `Aujourd'hui${time}`, tone: "today" };
  if (diff === 1) return { label: `Demain${time}`, tone: "soon" };
  return { label: `${formatDay(dueOn)}${time}`, tone: diff <= 7 ? "soon" : "later" };
}

/** « 1 h 30 », « 45 min ». */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}`;
}
