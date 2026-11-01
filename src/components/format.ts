/**
 * Formats d'affichage partagés (dates et heures en français, fuseau de Bruxelles).
 * Utilisables côté serveur comme côté navigateur.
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
  return new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: TIME_ZONE })
    .format(date)
    .toUpperCase();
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
