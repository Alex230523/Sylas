import { zonedTimeToInstant } from "../../lib/time";

/**
 * Course du soleil (lot 10) : position du soleil pour un lieu, un jour et une
 * heure, d'après l'algorithme simplifié de la NOAA (précis à quelques dixièmes
 * de degré : largement assez pour placer des ombres). Fonctions pures.
 */
export type SunPosition = {
  /** Azimut en degrés depuis le nord, dans le sens des aiguilles d'une montre. */
  azimuth: number;
  /** Hauteur au-dessus de l'horizon en degrés (négative la nuit). */
  elevation: number;
};

/** Position par défaut quand le terrain n'en a pas : Bruxelles (dit à l'écran). */
export const DEFAULT_LOCATION = { latitude: 50.85, longitude: 4.35 } as const;

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function solarPosition(date: Date, latitude: number, longitude: number): SunPosition {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((date.getTime() - start) / 86_400_000) + 1;
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hour - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);
  const trueSolarMinutes = hour * 60 + eqTime + 4 * longitude;
  const hourAngle = rad(trueSolarMinutes / 4 - 180);
  const lat = rad(latitude);
  const cosZenith = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)));
  const elevation = 90 - deg(zenith);
  const sinZ = Math.sin(zenith);
  let azimuth = 180;
  if (sinZ > 1e-6) {
    const cosAz = (Math.sin(decl) - Math.sin(lat) * Math.cos(zenith)) / (Math.cos(lat) * sinZ);
    azimuth = deg(Math.acos(Math.min(1, Math.max(-1, cosAz))));
    // acos donne l'angle depuis le nord sans dire de quel côté : l'après-midi, le soleil est à l'ouest.
    azimuth = hourAngle > 0 ? 360 - azimuth : azimuth;
  }
  return { azimuth: Math.round(azimuth * 10) / 10, elevation: Math.round(elevation * 10) / 10 };
}

/** Le jour et l'heure choisis au curseur, à l'heure de Bruxelles. */
export function sunInstant(day: string, hour: number): Date {
  const h = Math.max(0, Math.min(23.99, hour));
  const hh = String(Math.floor(h)).padStart(2, "0");
  const mm = String(Math.round((h % 1) * 60) % 60).padStart(2, "0");
  return zonedTimeToInstant(day, `${hh}:${mm}`);
}

/**
 * Direction vers le soleil dans le repère du plan (x est, y sud, z haut), pour
 * la lumière de la scène. `northDeg` : angle entre le haut du plan et le nord.
 */
export function sunDirection(sun: SunPosition, northDeg = 0): { x: number; y: number; z: number } {
  const az = rad(sun.azimuth - northDeg);
  const el = rad(Math.max(sun.elevation, -5));
  return { x: Math.sin(az) * Math.cos(el), y: -Math.cos(az) * Math.cos(el), z: Math.sin(el) };
}

/** Jours repères du curseur des saisons. */
export const SEASON_DAYS = [
  { id: "winter", label: "21 décembre", monthDay: "12-21" },
  { id: "spring", label: "21 mars", monthDay: "03-21" },
  { id: "summer", label: "21 juin", monthDay: "06-21" },
  { id: "autumn", label: "21 septembre", monthDay: "09-21" },
] as const;
