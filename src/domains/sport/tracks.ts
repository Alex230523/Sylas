import { gunzipSync } from "node:zlib";

/**
 * Traces GPS des treks (17 décembre, demande d'Alex) : lecture des fichiers
 * de l'archive Strava (GPX, TCX, FIT, éventuellement compressés) et de la
 * route d'une séance Apple Santé, puis allègement et chiffres (distance,
 * dénivelé). Fonctions pures : aucune base, aucun réseau.
 *
 * Pas de dépendance : GPX et TCX sont du XML très régulier, lu par
 * expressions ; FIT est un format binaire documenté (Garmin FIT SDK), dont on
 * ne lit que les messages « record » (latitude, longitude, altitude, heure).
 */
export type TrackPoint = {
  lat: number;
  lon: number;
  ele: number | null;
  time: Date | null;
  /** Fréquence cardiaque à ce point, quand le fichier la donne (FIT, TCX, extension GPX) : sert à l'allure et aux zones. */
  hr?: number | null;
};

/** Une fréquence cardiaque plausible, en battements par minute ; sinon null. */
export const validBpm = (value: number | null | undefined): number | null =>
  value !== null && value !== undefined && Number.isFinite(value) && value >= 30 && value <= 230 ? Math.round(value) : null;

const validCoordinate = (lat: number, lon: number) =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

function point(lat: number, lon: number, ele: number | null, time: Date | null, hr: number | null = null): TrackPoint | null {
  if (!validCoordinate(lat, lon)) return null;
  const bpm = validBpm(hr);
  return {
    lat,
    lon,
    ele: ele !== null && Number.isFinite(ele) && ele > -500 && ele < 9000 ? ele : null,
    time: time && !Number.isNaN(time.getTime()) ? time : null,
    ...(bpm === null ? {} : { hr: bpm }),
  };
}

function tagValue(block: string, tag: string): string | null {
  const m = new RegExp(`<(?:\\w+:)?${tag}>\\s*([^<]*?)\\s*</(?:\\w+:)?${tag}>`).exec(block);
  return m ? m[1]! : null;
}

function attribute(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"|\\b${name}\\s*=\\s*'([^']*)'`).exec(tag);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

/** GPX : points de trace (`trkpt`), à défaut points de route (`rtept`). */
export function parseGpx(xml: string): TrackPoint[] {
  const points: TrackPoint[] = [];
  for (const kind of ["trkpt", "rtept"]) {
    const re = new RegExp(`<(?:\\w+:)?${kind}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${kind}>)`, "g");
    for (const m of xml.matchAll(re)) {
      const lat = Number(attribute(m[1]!, "lat"));
      const lon = Number(attribute(m[1]!, "lon"));
      const body = m[2] ?? "";
      const ele = tagValue(body, "ele");
      const time = tagValue(body, "time");
      // Extension Garmin (`gpxtpx:hr`) ou équivalente : la fréquence cardiaque au point.
      const hr = tagValue(body, "hr");
      const p = point(lat, lon, ele === null ? null : Number(ele), time ? new Date(time) : null, hr === null ? null : Number(hr));
      if (p) points.push(p);
    }
    if (points.length) break;
  }
  return points;
}

/** TCX (Garmin Training Center) : `Trackpoint` avec `Position`. */
export function parseTcx(xml: string): TrackPoint[] {
  const points: TrackPoint[] = [];
  for (const m of xml.matchAll(/<(?:\w+:)?Trackpoint\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/g)) {
    const body = m[1]!;
    const lat = tagValue(body, "LatitudeDegrees");
    const lon = tagValue(body, "LongitudeDegrees");
    if (lat === null || lon === null) continue;
    const ele = tagValue(body, "AltitudeMeters");
    const time = tagValue(body, "Time");
    const hr = /<(?:\w+:)?HeartRateBpm\b[^>]*>([\s\S]*?)<\/(?:\w+:)?HeartRateBpm>/.exec(body);
    const bpm = hr ? tagValue(hr[1]!, "Value") : null;
    const p = point(
      Number(lat),
      Number(lon),
      ele === null ? null : Number(ele),
      time ? new Date(time) : null,
      bpm === null ? null : Number(bpm),
    );
    if (p) points.push(p);
  }
  return points;
}

// FIT : secondes depuis le 31 décembre 1989 à minuit UTC.
const FIT_EPOCH = Date.UTC(1989, 11, 31);
const SEMICIRCLE = 180 / 2 ** 31;

type FieldDef = { num: number; size: number; baseType: number };
type MessageDef = { global: number; little: boolean; fields: FieldDef[]; devSize: number };

function readField(view: DataView, offset: number, f: FieldDef, little: boolean): number | null {
  // Seuls les entiers utiles à une trace sont lus ; une valeur « invalide » du FIT vaut null.
  switch (f.baseType & 0x1f) {
    case 0x05: // sint32
    case 0x06: // uint32 (bit d'extension dans 0x86)
    case 0x0c: {
      if (f.size !== 4) return null;
      const signed = (f.baseType & 0x1f) === 0x05;
      const v = signed ? view.getInt32(offset, little) : view.getUint32(offset, little);
      if (signed ? v === 0x7fffffff : v === 0xffffffff) return null;
      return v;
    }
    case 0x04: // uint16
    case 0x0b: {
      if (f.size !== 2) return null;
      const v = view.getUint16(offset, little);
      return v === 0xffff ? null : v;
    }
    case 0x02: {
      // uint8 : la fréquence cardiaque d'un message « record ».
      if (f.size !== 1) return null;
      const v = view.getUint8(offset);
      return v === 0xff ? null : v;
    }
    default:
      return null;
  }
}

/** FIT (Garmin, Wahoo, montres) : messages « record » (global 20). Un fichier abîmé rend ce qui a pu être lu. */
export function parseFit(data: Uint8Array): TrackPoint[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.byteLength < 14) return [];
  const headerSize = data[0]!;
  if (String.fromCharCode(data[8]!, data[9]!, data[10]!, data[11]!) !== ".FIT") return [];
  const dataSize = view.getUint32(4, true);
  const end = Math.min(headerSize + dataSize, data.byteLength);
  const defs = new Map<number, MessageDef>();
  const points: TrackPoint[] = [];
  let lastTimestamp: number | null = null;
  let offset = headerSize;
  try {
    while (offset < end) {
      const header = data[offset++]!;
      if (header & 0x80) {
        // En-tête compressé : message de données, heure relative sur 5 bits.
        const local = (header >> 5) & 0x03;
        const def = defs.get(local);
        if (!def) return points;
        const delta = header & 0x1f;
        if (lastTimestamp !== null) {
          lastTimestamp = (lastTimestamp & ~0x1f) + delta + (delta < (lastTimestamp & 0x1f) ? 0x20 : 0);
        }
        offset = readData(view, offset, def, points, lastTimestamp, (t) => (lastTimestamp = t));
        continue;
      }
      const local = header & 0x0f;
      if (header & 0x40) {
        const hasDev = (header & 0x20) !== 0;
        offset += 1; // réservé
        const little = data[offset++] === 0;
        const global = little ? view.getUint16(offset, true) : view.getUint16(offset, false);
        offset += 2;
        const count = data[offset++]!;
        const fields: FieldDef[] = [];
        for (let i = 0; i < count; i++) {
          fields.push({ num: data[offset]!, size: data[offset + 1]!, baseType: data[offset + 2]! });
          offset += 3;
        }
        let devSize = 0;
        if (hasDev) {
          const devCount = data[offset++]!;
          for (let i = 0; i < devCount; i++) {
            devSize += data[offset + 1]!;
            offset += 3;
          }
        }
        defs.set(local, { global, little, fields, devSize });
      } else {
        const def = defs.get(local);
        if (!def) return points;
        offset = readData(view, offset, def, points, lastTimestamp, (t) => (lastTimestamp = t));
      }
    }
  } catch {
    // Fichier tronqué : on garde les points lus jusque-là.
  }
  return points;
}

function readData(
  view: DataView,
  start: number,
  def: MessageDef,
  points: TrackPoint[],
  compressedTimestamp: number | null,
  setTimestamp: (t: number) => void,
): number {
  let offset = start;
  let lat: number | null = null;
  let lon: number | null = null;
  let altitude: number | null = null;
  let enhancedAltitude: number | null = null;
  let timestamp: number | null = null;
  let heartRate: number | null = null;
  for (const f of def.fields) {
    if (def.global === 20 || f.num === 253) {
      const v = readField(view, offset, f, def.little);
      if (f.num === 253) timestamp = v;
      else if (f.num === 0) lat = v === null ? null : (v | 0) * SEMICIRCLE;
      else if (f.num === 1) lon = v === null ? null : (v | 0) * SEMICIRCLE;
      else if (f.num === 2) altitude = v === null ? null : v / 5 - 500;
      else if (f.num === 78) enhancedAltitude = v === null ? null : v / 5 - 500;
      else if (f.num === 3) heartRate = v;
    }
    offset += f.size;
  }
  offset += def.devSize;
  if (timestamp !== null) setTimestamp(timestamp);
  const t = timestamp ?? compressedTimestamp;
  if (def.global === 20 && lat !== null && lon !== null) {
    const p = point(lat, lon, enhancedAltitude ?? altitude, t === null ? null : new Date(FIT_EPOCH + t * 1000), heartRate);
    if (p) points.push(p);
  }
  return offset;
}

/** Lit un fichier de l'archive Strava d'après son nom (« activities/123.fit.gz »). */
export function parseTrackFile(name: string, content: Uint8Array): TrackPoint[] {
  let lower = name.toLowerCase();
  let bytes = content;
  if (lower.endsWith(".gz")) {
    bytes = new Uint8Array(gunzipSync(bytes));
    lower = lower.slice(0, -3);
  }
  if (lower.endsWith(".fit")) return parseFit(bytes);
  const text = new TextDecoder().decode(bytes);
  if (lower.endsWith(".gpx")) return parseGpx(text);
  if (lower.endsWith(".tcx")) return parseTcx(text);
  return [];
}

const EARTH_M = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type TrackStats = {
  distanceM: number;
  /** Dénivelé positif, avec un seuil de 3 m pour ne pas compter le bruit de l'altimètre. */
  elevationGainM: number | null;
  startedAt: Date | null;
  endedAt: Date | null;
  bbox: [number, number, number, number];
};

export function trackStats(points: readonly TrackPoint[]): TrackStats | null {
  if (!points.length) return null;
  let distance = 0;
  let gain = 0;
  let hasEle = false;
  let reference: number | null = null;
  let [minLon, minLat, maxLon, maxLat] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    if (i > 0) distance += haversine(points[i - 1]!, p);
    minLon = Math.min(minLon, p.lon);
    maxLon = Math.max(maxLon, p.lon);
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    if (p.ele !== null) {
      hasEle = true;
      if (reference === null) reference = p.ele;
      else if (p.ele - reference >= 3) {
        gain += p.ele - reference;
        reference = p.ele;
      } else if (p.ele < reference) reference = p.ele;
    }
  }
  const times = points.map((p) => p.time).filter((t): t is Date => t !== null);
  return {
    distanceM: Math.round(distance),
    elevationGainM: hasEle ? Math.round(gain) : null,
    startedAt: times[0] ?? null,
    endedAt: times.at(-1) ?? null,
    bbox: [minLon, minLat, maxLon, maxLat],
  };
}

/** Distance d'un point au segment [a, b], en mètres (projection locale, suffisante à l'échelle d'une rando). */
function segmentDistance(p: TrackPoint, a: TrackPoint, b: TrackPoint): number {
  const k = Math.cos(rad((a.lat + b.lat) / 2));
  const ax = a.lon * k;
  const bx = b.lon * k;
  const px = p.lon * k;
  const dx = bx - ax;
  const dy = b.lat - a.lat;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (p.lat - a.lat) * dy) / len));
  const x = ax + t * dx - px;
  const y = a.lat + t * dy - p.lat;
  return rad(Math.sqrt(x * x + y * y)) * EARTH_M;
}

/**
 * Allège une trace (Douglas-Peucker, itératif) : garde la forme à `toleranceM`
 * près, puis relâche la tolérance tant qu'il reste plus de `maxPoints` points.
 */
export function simplifyTrack(points: readonly TrackPoint[], toleranceM = 5, maxPoints = 2000): TrackPoint[] {
  if (points.length <= 2) return [...points];
  let tolerance = toleranceM;
  for (;;) {
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;
    const stack: [number, number][] = [[0, points.length - 1]];
    while (stack.length) {
      const [first, last] = stack.pop()!;
      let max = 0;
      let index = -1;
      for (let i = first + 1; i < last; i++) {
        const d = segmentDistance(points[i]!, points[first]!, points[last]!);
        if (d > max) {
          max = d;
          index = i;
        }
      }
      if (index !== -1 && max > tolerance) {
        keep[index] = 1;
        stack.push([first, index], [index, last]);
      }
    }
    const result = points.filter((_, i) => keep[i] === 1);
    if (result.length <= maxPoints) return result;
    tolerance *= 2;
  }
}

/** Forme stockée (chiffrée) : [lon, lat, altitude?] arrondis (~1 m, 1 m) ; l'heure n'est pas gardée. */
export type StoredTrack = [number, number, number | null][];

export function toStoredTrack(points: readonly TrackPoint[]): StoredTrack {
  return points.map((p) => [Math.round(p.lon * 1e5) / 1e5, Math.round(p.lat * 1e5) / 1e5, p.ele === null ? null : Math.round(p.ele)]);
}

export function fromStoredTrack(track: StoredTrack): TrackPoint[] {
  return track.map(([lon, lat, ele]) => ({ lon, lat, ele, time: null }));
}
