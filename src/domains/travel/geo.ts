import { countryCodeFromName } from "./countries";

/**
 * Géographie (lot 6) : distances, villes tirées des photos d'Immich, cadre
 * d'un ensemble de points. Fichier pur.
 */

export type Point = { latitude: number; longitude: number };

const EARTH_RADIUS_KM = 6371;

/** Distance à vol d'oiseau, en kilomètres. */
export function haversineKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Coordonnée arrondie (4 décimales : une dizaine de mètres, assez pour un pin). */
export function roundCoordinate(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export type PhotoMeta = {
  localDay: string;
  latitude: number | null;
  longitude: number | null;
  city: string | null;
  region: string | null;
  country: string | null;
};

export type PhotoCity = {
  /** « JP|Tokyo|Shibuya » : la clé d'un lieu tiré des photos (rejouable). */
  key: string;
  city: string;
  region: string | null;
  countryCode: string | null;
  country: string | null;
  latitude: number;
  longitude: number;
  firstDay: string;
  lastDay: string;
  photos: number;
};

/**
 * Les villes d'un ensemble de photos (géocodage inverse d'Immich) : une par
 * pays, région et ville, au centre de ses photos. Une photo sans GPS ni ville
 * ne donne rien.
 */
export function photoCities(photos: readonly PhotoMeta[]): PhotoCity[] {
  const groups = new Map<string, { meta: PhotoMeta; days: string[]; lat: number; lon: number; n: number }>();
  for (const photo of photos) {
    if (photo.latitude === null || photo.longitude === null || !photo.city?.trim()) continue;
    const code = countryCodeFromName(photo.country);
    const key = [code ?? (photo.country?.trim() || "?"), photo.region?.trim() || "", photo.city.trim()].join("|").slice(0, 400);
    const group = groups.get(key) ?? { meta: photo, days: [], lat: 0, lon: 0, n: 0 };
    group.days.push(photo.localDay);
    group.lat += photo.latitude;
    group.lon += photo.longitude;
    group.n++;
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, g]) => {
      const days = [...g.days].sort();
      return {
        key,
        city: g.meta.city!.trim(),
        region: g.meta.region?.trim() || null,
        countryCode: countryCodeFromName(g.meta.country),
        country: g.meta.country?.trim() || null,
        latitude: roundCoordinate(g.lat / g.n),
        longitude: roundCoordinate(g.lon / g.n),
        firstDay: days[0]!,
        lastDay: days[days.length - 1]!,
        photos: g.n,
      };
    })
    .sort((a, b) => a.firstDay.localeCompare(b.firstDay) || b.photos - a.photos);
}

/** Cadre [ouest, sud, est, nord] d'un ensemble de points, ou null s'il n'y en a aucun. */
export function boundsOf(points: readonly Point[]): [number, number, number, number] | null {
  if (!points.length) return null;
  let west = 180;
  let south = 90;
  let east = -180;
  let north = -90;
  for (const p of points) {
    west = Math.min(west, p.longitude);
    east = Math.max(east, p.longitude);
    south = Math.min(south, p.latitude);
    north = Math.max(north, p.latitude);
  }
  return [west, south, east, north];
}

/**
 * Deux pins se chevaucheraient-ils sur la carte cadrée sur l'ensemble ? Un pin est une cible de 24 px (WCAG 2.5.8) :
 * dès que deux se touchent, la carte passe à la couche groupée, qui les réunit sous un effectif. Estimation prudente,
 * pour un cadre étroit (un téléphone) et le zoom maximal du cadrage (6).
 */
export function pinsWouldOverlap(
  points: readonly Point[],
  frame = { width: 300, height: 300, padding: 60, maxZoom: 6, target: 24 },
): boolean {
  if (points.length < 2) return false;
  const bounds = boundsOf(points);
  if (!bounds) return false;
  const [west, south, east, north] = bounds;
  const perPixel = Math.max(
    (east - west) / (frame.width - 2 * frame.padding),
    (north - south) / (frame.height - 2 * frame.padding),
    360 / (256 * 2 ** frame.maxZoom),
  );
  const reach = frame.target * perPixel;
  const sorted = [...points].sort((a, b) => a.longitude - b.longitude);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j]!.longitude - sorted[i]!.longitude < reach; j++) {
      if (Math.abs(sorted[j]!.latitude - sorted[i]!.latitude) < reach) return true;
    }
  }
  return false;
}
