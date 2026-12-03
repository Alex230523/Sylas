/**
 * Règles pures du module Streameo (lot 9, ADR 0035) : ce qui se reprend, ce
 * qui s'écrit à l'écran, les paliers de trophées.
 */
export type MediaKind = "movie" | "episode" | "video";

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = { movie: "Film", episode: "Épisode", video: "Vidéo" };

/** Une lecture se reprend après 1 minute vue, avant 95 % de la durée, dans les 90 jours. */
export const RESUME_MIN_SECONDS = 60;
export const RESUME_MAX_SHARE = 0.95;
export const RESUME_DAYS = 90;

export function isResumable(
  watch: { status: "watching" | "finished"; positionSeconds: number; durationSeconds: number | null; lastEventAt: Date },
  now = new Date(),
): boolean {
  if (watch.status !== "watching" || watch.positionSeconds < RESUME_MIN_SECONDS) return false;
  if (watch.durationSeconds && watch.positionSeconds >= watch.durationSeconds * RESUME_MAX_SHARE) return false;
  return now.getTime() - watch.lastEventAt.getTime() <= RESUME_DAYS * 86_400_000;
}

/** Pourcentage vu (0 à 100), ou `null` sans durée connue. */
export function progressPct(positionSeconds: number, durationSeconds: number | null): number | null {
  if (!durationSeconds) return null;
  return Math.max(0, Math.min(100, Math.round((positionSeconds / durationSeconds) * 100)));
}

/** « Série — S1 · É3 : Titre » pour un épisode, le titre seul sinon. */
export function mediaLabel(m: {
  kind: MediaKind;
  title: string;
  seriesTitle: string | null;
  season: number | null;
  episode: number | null;
}): string {
  if (m.kind !== "episode" || !m.seriesTitle) return m.title;
  const code = [m.season !== null ? `S${m.season}` : null, m.episode !== null ? `É${m.episode}` : null].filter(Boolean).join(" · ");
  return `${m.seriesTitle}${code ? ` — ${code}` : ""} : ${m.title}`;
}

/** « 1 h 42 », « 12 min ». */
export function durationLabel(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** Paliers de films vus (films différents, tous profils) qui font gagner un trophée. */
export const FILM_MILESTONES = [10, 25, 50, 100, 250, 500, 1000] as const;

/** Paliers atteints avec `count` films différents. */
export function reachedMilestones(count: number): number[] {
  return FILM_MILESTONES.filter((m) => count >= m);
}

/**
 * Lien « Reprendre » : gardé seulement s'il mène à Streameo. Sans adresse de
 * Streameo réglée, tout lien http(s) est accepté ; avec, il doit être sur le
 * même site (une donnée envoyée ne fait jamais sortir Alex vers ailleurs).
 */
export function safeMediaUrl(url: string | null | undefined, baseUrl: string | null): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;
  if (baseUrl) {
    try {
      if (parsed.origin !== new URL(baseUrl).origin) return null;
    } catch {
      return null;
    }
  }
  return parsed.href.slice(0, 1000);
}

/**
 * Un événement « lecture lancée » est-il EN DIRECT ? Un lot renvoyé après une
 * coupure ne doit pas tamiser les lumières pour un film lancé il y a 3 heures.
 */
export function isLive(at: Date, now = new Date()): boolean {
  const age = now.getTime() - at.getTime();
  return age >= -120_000 && age <= 10 * 60_000;
}
