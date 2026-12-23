/**
 * Dates et heures « murales » à Bruxelles, sans dépendance ni fuseau du
 * serveur : le NAS, la CI et un portable doivent calculer la même chose.
 *
 * Deux sortes de valeurs circulent dans SYLAS :
 * - un **instant** (`Date`, `timestamptz`) : un point précis du temps ;
 * - une **date locale** (`"2026-11-05"`, colonne `date`) et une **heure
 *   locale** (`"14:30"`) : ce qu'Alex lit sur son calendrier à Bruxelles.
 * Les conversions passent par l'API Intl (règles officielles des fuseaux,
 * changements d'heure compris).
 */
export const TIME_ZONE = "Europe/Brussels";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number };

const WEEKDAYS: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

/** Composantes d'un instant dans un fuseau ; `weekday` : 0 = lundi … 6 = dimanche. */
export function zonedParts(date: Date, timeZone = TIME_ZONE): ZonedParts {
  const parts: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(date)) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday ?? "Mon"] ?? 0,
  };
}

/**
 * Années acceptées pour une date saisie. Hors de cette plage, c'est une faute
 * de frappe : dans Safari, taper « 8 » dans l'année d'un champ date donne
 * « 0008 » (une fin de validité en l'an 8 avait été enregistrée).
 */
export const MIN_YEAR = 1850;
export const MAX_YEAR = 2200;

/** Vrai si la chaîne est une date AAAA-MM-JJ qui existe, dans une année plausible. */
export function isLocalDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  if (Number(m[1]) < MIN_YEAR || Number(m[1]) > MAX_YEAR) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export function isLocalTime(value: string): boolean {
  return TIME_RE.test(value);
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, "0");
}

/** Date locale (AAAA-MM-JJ) d'un instant ; par défaut aujourd'hui à Bruxelles. */
export function localDate(date: Date = new Date(), timeZone = TIME_ZONE): string {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Heure locale (HH:MM) d'un instant. */
export function localTime(date: Date, timeZone = TIME_ZONE): string {
  const p = zonedParts(date, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

function parseDate(value: string): [number, number, number] {
  const m = DATE_RE.exec(value);
  if (!m || !isLocalDate(value)) throw new RangeError(`date invalide : ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Décalage (ms) entre l'heure murale du fuseau et UTC, à cet instant. */
function offsetMs(instant: number, timeZone: string): number {
  const whole = Math.floor(instant / 1000) * 1000;
  const p = zonedParts(new Date(whole), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - whole;
}

/**
 * Instant d'une heure murale (« le 5 novembre à 14:30 à Bruxelles »).
 * Pendant le passage à l'heure d'été, une heure qui n'existe pas (02:30) est
 * décalée d'une heure (03:30) ; pendant le retour à l'heure d'hiver, l'heure
 * qui existe deux fois est prise à l'heure d'hiver.
 */
export function zonedTimeToInstant(date: string, time = "00:00", timeZone = TIME_ZONE): Date {
  const [y, m, d] = parseDate(date);
  const t = TIME_RE.exec(time);
  if (!t) throw new RangeError(`heure invalide : ${time}`);
  const wall = Date.UTC(y, m - 1, d, Number(t[1]), Number(t[2]), Number(t[3] ?? 0));
  // Le décalage dépend de l'instant cherché : une première estimation, puis une correction près d'un changement d'heure.
  const first = offsetMs(wall, timeZone);
  let result = wall - first;
  const second = offsetMs(result, timeZone);
  if (second !== first) result = wall - second;
  return new Date(result);
}

/** Ajoute (ou retire) des jours à une date locale. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = parseDate(date);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

/** Nombre de jours de `from` à `to` (négatif si `to` est avant). */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parseDate(from);
  const [y2, m2, d2] = parseDate(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Jour de la semaine d'une date locale : 0 = lundi … 6 = dimanche. */
export function weekdayOf(date: string): number {
  const [y, m, d] = parseDate(date);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Lundi de la semaine d'une date locale. */
export function startOfWeek(date: string): string {
  return addDays(date, -weekdayOf(date));
}

/** Numéro de semaine ISO 8601 d'une date locale (la semaine 1 est celle du premier jeudi de l'année). */
export function isoWeek(date: string): number {
  const thursday = addDays(startOfWeek(date), 3);
  const firstThursday = addDays(startOfWeek(`${thursday.slice(0, 4)}-01-04`), 3);
  return Math.round(daysBetween(firstThursday, thursday) / 7) + 1;
}

/** Début (00:00 à Bruxelles) d'une date locale, en instant. */
export function startOfLocalDay(date: string, timeZone = TIME_ZONE): Date {
  return zonedTimeToInstant(date, "00:00", timeZone);
}
