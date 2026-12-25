import { formatDistance, formatDuration } from "../sport/format";

/**
 * Atlas : additionner le sport de plusieurs voyages (pur, lu aussi par le navigateur).
 *
 * Les séances viennent de `trip-sources.ts`, rapprochées d'un voyage par ses
 * dates seulement. Ici elles ne sont plus que des nombres : ni titre, ni lieu.
 */
export type SportPart = {
  id: string;
  day: string;
  durationSeconds: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
};
export type SportSum = { count: number; days: number; durationSeconds: number; distanceM: number; elevationGainM: number };

/** Totaux de plusieurs voyages : une séance faite pendant deux voyages qui se chevauchent ne compte qu'une fois. */
export function distinctSport(parts: readonly (readonly SportPart[])[]): SportSum {
  const seen = new Map<string, SportPart>();
  for (const list of parts) for (const part of list) seen.set(part.id, part);
  const all = [...seen.values()];
  return {
    count: all.length,
    days: new Set(all.map((w) => w.day)).size,
    durationSeconds: all.reduce((n, w) => n + (w.durationSeconds ?? 0), 0),
    distanceM: all.reduce((n, w) => n + (w.distanceM ?? 0), 0),
    elevationGainM: all.reduce((n, w) => n + (w.elevationGainM ?? 0), 0),
  };
}

/** « 5 séances sur 4 jours · 6 h 30 · 42 km · 350 m de dénivelé » ; seules les grandeurs connues s'écrivent. */
export function sportSummary(t: SportSum): string {
  return [
    `${t.count} séance${t.count > 1 ? "s" : ""} sur ${t.days} jour${t.days > 1 ? "s" : ""}`,
    t.durationSeconds > 0 ? formatDuration(t.durationSeconds) : null,
    t.distanceM > 0 ? formatDistance(t.distanceM) : null,
    t.elevationGainM > 0 ? `${t.elevationGainM} m de dénivelé` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
