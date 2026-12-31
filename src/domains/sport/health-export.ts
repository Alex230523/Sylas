import { createHash } from "node:crypto";
import { addDays, localDate, zonedParts, TIME_ZONE } from "../../lib/time";
import { acceptsUnit, toBloodPressure, toCanonical, type ObservationKind, type ObservationValue } from "../health/catalog";
import type { DailyMetric, MetricKind, ScalarMetricKind } from "../health/measures";
import { normalizeSport, type Sport } from "./format";
import type { TrackPoint } from "./tracks";

/**
 * Lecture d'un envoi de Health Auto Export (app iOS qui exporte Apple Santé
 * vers une adresse REST), ADR 0028. Fonction pure : elle ne touche pas à la
 * base, elle transforme le JSON reçu en séances et en mesures journalières
 * propres, en ignorant (et en comptant) ce qu'elle ne comprend pas.
 *
 * Format (help.healthyapps.dev, « Export format ») :
 *
 *   { "data": { "workouts": [ … ], "metrics": [ { "name", "units", "data": [ … ] } ] } }
 *
 * - dates « yyyy-MM-dd HH:mm:ss Z » (ex. « 2026-12-03 07:12:45 +0100 ») ;
 * - séances « version 2 » : id, name, start, end, duration (secondes),
 *   distance {qty, units}, activeEnergyBurned, heartRate {min, avg, max},
 *   avgHeartRate, maxHeartRate, elevationUp, location, isIndoor, et, si
 *   l'automatisation inclut les routes, route [{latitude, longitude,
 *   altitude, timestamp}] et temperature {qty, units} (section Trek) ; la
 *   « version 1 » n'a ni id ni duration et dit activeEnergy ;
 * - mesures en snake_case : sleep_analysis (agrégé : totalSleep, asleep,
 *   core, deep, rem, awake, inBed, sleepStart, sleepEnd ; ou par phases avec
 *   `value`), heart_rate_variability (ms), resting_heart_rate, weight_&_body_mass,
 *   step_count, mindful_minutes, active_energy, vo2_max (plan unique 12),
 *   heart_rate ({date, Min, Avg, Max} ou {date, qty} ; ADR 0062) ;
 * - observations horodatées (ADR 0058), au format commun {date, qty, source} :
 *   weight_&_body_mass, body_fat_percentage, body_mass_index, lean_body_mass,
 *   height, waist_circumference, blood_oxygen_saturation, respiratory_rate ;
 *   blood_pressure a son format : {date, systolic, diastolic, source}. Chaque
 *   point garde son heure, son décalage horaire et sa source ; une unité
 *   inconnue écarte le point (compté dans `ignored`), elle n'est pas devinée.
 *
 * Réglage conseillé (runbook brancher-apple-sante.md) : données agrégées par
 * jour. Une mesure reçue REMPLACE celle du même jour : un envoi doit donc
 * contenir la journée entière (période « 7 derniers jours » ou « aujourd'hui »).
 */
export type HealthWorkout = {
  /** Identifiant Apple Santé, ou empreinte du nom et des heures (version 1 sans identifiant). */
  healthId: string;
  name: string;
  sport: Sport;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  distanceM: number | null;
  activeKcal: number | null;
  avgHr: number | null;
  maxHr: number | null;
  elevationGainM: number | null;
  indoor: boolean | null;
  /** Température notée par la montre (°C). */
  temperatureC: number | null;
  /** Trace GPS, si Health Auto Export envoie les routes ; null sinon. */
  route: TrackPoint[] | null;
  /** Mesures de cardio pendant la séance (`heartRateData`), pour l'allure et les zones ; vide sinon. */
  heartSamples: { time: Date; bpm: number }[];
};

/** Une observation à son heure, déjà dans l'unité du catalogue (src/domains/health/catalog.ts). */
export type ParsedObservation = {
  kind: ObservationKind;
  measuredAt: Date;
  utcOffsetMinutes: number | null;
  value: ObservationValue;
  /** Champ `source` de Health Auto Export (application ou appareil), s'il est donné. */
  origin: string | null;
};

/**
 * Pourquoi un point n'a pas été gardé, SANS sa valeur : la mesure est inconnue de
 * SYLAS, son unité l'est pour cette mesure, ou le point est illisible (date,
 * valeur hors bornes, tension incomplète). « removed » : une observation qu'Alex
 * a retirée et que la source renvoie (ajouté à la réception, pas par ce lecteur).
 */
export type IgnoredReason = "unknown_metric" | "unknown_unit" | "unreadable" | "removed";
export type IgnoredDetail = { name: string; reason: IgnoredReason; unit: string | null; count: number };
export const MAX_IGNORED_DETAILS = 30;

export type ParsedHealthExport = {
  workouts: HealthWorkout[];
  metrics: DailyMetric[];
  observations: ParsedObservation[];
  ignored: number;
  /** Le détail de `ignored` par mesure (les séances illisibles sont sous « workouts »), 30 lignes au plus. */
  ignoredDetails: IgnoredDetail[];
};

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(?:([+-])(\d{2}):?(\d{2})|Z)?$/;

/** « 2026-12-03 07:12:45 +0100 » (ou ISO 8601) → instant ; null si illisible. */
export function parseHealthDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const m = DATE_RE.exec(text);
  if (m) {
    const [, y, mo, d, h, mi, s, sign, oh, om] = m;
    const offset = sign ? `${sign}${oh}:${om}` : "Z";
    const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s ?? "00"}${offset}`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = new Date(`${text}T12:00:00Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

/** Décalage écrit dans la date (« +0100 » → 60) ; null si la date n'en porte pas : il n'est pas déduit. */
export function parseHealthOffset(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = DATE_RE.exec(value.trim());
  if (!m) return null;
  if (!m[7]) return /Z$/.test(value.trim()) ? 0 : null;
  return (m[7] === "-" ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9]));
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/** Quantité d'un objet {qty, units} (ou d'un nombre seul). */
function quantity(value: unknown): { qty: number; units: string } | null {
  if (isObject(value)) {
    const qty = num(value.qty);
    return qty === null ? null : { qty, units: typeof value.units === "string" ? value.units.trim().toLowerCase() : "" };
  }
  const qty = num(value);
  return qty === null ? null : { qty, units: "" };
}

function toMeters(q: { qty: number; units: string } | null): number | null {
  if (!q) return null;
  const factor: Record<string, number> = { km: 1000, mi: 1609.344, m: 1, yd: 0.9144, ft: 0.3048, "": 1000 };
  const f = factor[q.units];
  return f === undefined ? null : q.qty * f;
}

function toKcal(q: { qty: number; units: string } | null): number | null {
  if (!q) return null;
  if (q.units === "kj") return q.qty / 4.184;
  if (q.units === "kcal" || q.units === "cal" || q.units === "") return q.qty;
  return null;
}

function toElevationMeters(q: { qty: number; units: string } | null): number | null {
  if (!q) return null;
  if (q.units === "ft") return q.qty * 0.3048;
  if (q.units === "m" || q.units === "") return q.qty;
  return null;
}

function toSeconds(value: unknown): number | null {
  const n = num(value);
  if (n !== null) return n;
  const q = quantity(value);
  if (!q) return null;
  const factor: Record<string, number> = { s: 1, sec: 1, min: 60, hr: 3600, h: 3600 };
  const f = factor[q.units];
  return f === undefined ? null : q.qty * f;
}

const bounded = (value: number | null, min: number, max: number): number | null =>
  value !== null && value >= min && value <= max ? value : null;

function heartRates(w: Json): { avg: number | null; max: number | null } {
  const hr = isObject(w.heartRate) ? w.heartRate : null;
  let avg = quantity(hr?.avg)?.qty ?? quantity(w.avgHeartRate)?.qty ?? null;
  let max = quantity(hr?.max)?.qty ?? quantity(w.maxHeartRate)?.qty ?? null;
  // Version 1 : seulement la série heartRateData ({qty} ou {Avg, Max}).
  if ((avg === null || max === null) && Array.isArray(w.heartRateData) && w.heartRateData.length) {
    const points = w.heartRateData.filter(isObject);
    const avgs = points.map((p) => num(p.Avg) ?? num(p.qty)).filter((n): n is number => n !== null);
    const maxes = points.map((p) => num(p.Max) ?? num(p.qty)).filter((n): n is number => n !== null);
    if (avg === null && avgs.length) avg = avgs.reduce((a, b) => a + b, 0) / avgs.length;
    if (max === null && maxes.length) max = Math.max(...maxes);
  }
  return { avg: bounded(avg === null ? null : Math.round(avg), 20, 250), max: bounded(max === null ? null : Math.round(max), 20, 250) };
}

function energy(w: Json): number | null {
  const raw = w.activeEnergyBurned ?? w.activeEnergy;
  if (Array.isArray(raw)) {
    const total = raw.map((p) => toKcal(quantity(p))).filter((n): n is number => n !== null);
    return total.length ? total.reduce((a, b) => a + b, 0) : null;
  }
  return toKcal(quantity(raw));
}

function parseWorkout(w: unknown): HealthWorkout | null {
  if (!isObject(w) || typeof w.name !== "string" || !w.name.trim()) return null;
  const startedAt = parseHealthDate(w.start);
  if (!startedAt) return null;
  const endedAt = parseHealthDate(w.end);
  if (endedAt && endedAt < startedAt) return null;
  const name = w.name.trim().slice(0, 120);
  let duration = toSeconds(w.duration);
  if (duration === null && endedAt) duration = (endedAt.getTime() - startedAt.getTime()) / 1000;
  if (duration !== null && (duration < 0 || duration > 172_800)) return null;
  const id =
    typeof w.id === "string" && w.id.trim()
      ? w.id.trim().slice(0, 200)
      : `hae:${createHash("sha256")
          .update(`${name}|${String(w.start)}|${String(w.end ?? "")}`)
          .digest("hex")
          .slice(0, 40)}`;
  const location = typeof w.location === "string" ? w.location.toLowerCase() : null;
  const indoor =
    typeof w.isIndoor === "boolean"
      ? w.isIndoor
      : location
        ? location === "indoor"
        : /indoor|intérieur|interieur|tapis/i.test(name) || null;
  const { avg, max } = heartRates(w);
  const distance = toMeters(quantity(w.distance));
  const kcal = energy(w);
  const elevation = toElevationMeters(quantity(w.elevationUp));
  return {
    healthId: id,
    name,
    sport: normalizeSport(name),
    startedAt,
    endedAt,
    durationSeconds: duration === null ? null : Math.round(duration),
    distanceM: distance !== null && distance > 0 ? bounded(Math.round(distance), 0, 2_000_000) : null,
    activeKcal: kcal !== null && kcal > 0 ? bounded(Math.round(kcal), 0, 20_000) : null,
    avgHr: avg,
    maxHr: max,
    elevationGainM: elevation !== null && elevation > 0 ? bounded(Math.round(elevation), 0, 20_000) : null,
    indoor,
    temperatureC: toCelsius(quantity(w.temperature)),
    route: indoor ? null : parseRoute(w.route),
    heartSamples: parseHeartSamples(w.heartRateData),
  };
}

function toCelsius(q: { qty: number; units: string } | null): number | null {
  if (!q) return null;
  const c = q.units === "degf" || q.units === "°f" || q.units === "f" ? ((q.qty - 32) * 5) / 9 : q.qty;
  return c >= -60 && c <= 60 ? Math.round(c * 10) / 10 : null;
}

/** Mesures de cardio d'une séance : `{date, qty}` ou `{date, Avg}` ; les valeurs impossibles sont écartées. */
function parseHeartSamples(value: unknown): { time: Date; bpm: number }[] {
  if (!Array.isArray(value)) return [];
  const out: { time: Date; bpm: number }[] = [];
  for (const raw of value.slice(0, 20_000)) {
    if (!isObject(raw)) continue;
    const time = parseHealthDate(raw.date ?? raw.timestamp);
    const bpm = num(raw.Avg ?? raw.avg ?? raw.qty);
    if (time && bpm !== null && bpm >= 30 && bpm <= 230) out.push({ time, bpm: Math.round(bpm) });
  }
  return out;
}

/** Route d'une séance : points valides seulement ; moins de deux points, pas de trace. */
function parseRoute(value: unknown): TrackPoint[] | null {
  if (!Array.isArray(value)) return null;
  const points: TrackPoint[] = [];
  for (const raw of value.slice(0, 50_000)) {
    if (!isObject(raw)) continue;
    const lat = num(raw.latitude ?? raw.lat);
    const lon = num(raw.longitude ?? raw.lon);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
    const ele = num(raw.altitude ?? raw.elevation);
    points.push({ lat, lon, ele: ele !== null && ele > -500 && ele < 9000 ? ele : null, time: parseHealthDate(raw.timestamp) });
  }
  return points.length >= 2 ? points : null;
}

/** « weight_&_body_mass », « Heart Rate Variability (SDNN) » → nom canonique. */
export function canonicalMetricName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const METRIC_NAMES: Record<string, MetricKind> = {
  sleep_analysis: "sleep",
  heart_rate_variability: "hrv",
  heart_rate_variability_sdnn: "hrv",
  resting_heart_rate: "resting_hr",
  weight_body_mass: "weight",
  body_mass: "weight",
  weight: "weight",
  step_count: "steps",
  steps: "steps",
  mindful_minutes: "mindful",
  mindful_session: "mindful",
  active_energy: "active_energy",
  active_energy_burned: "active_energy",
  vo2_max: "vo2max",
  vo2max: "vo2max",
  heart_rate: "heart_rate",
};

/** Noms de Health Auto Export gardés aussi comme observations horodatées (le poids a les deux : valeur du jour et pesées). */
const OBSERVATION_NAMES: Record<string, ObservationKind> = {
  weight_body_mass: "weight",
  body_mass: "weight",
  weight: "weight",
  body_fat_percentage: "body_fat_pct",
  body_mass_index: "bmi",
  lean_body_mass: "lean_mass",
  height: "height",
  waist_circumference: "waist",
  blood_oxygen_saturation: "spo2",
  oxygen_saturation: "spo2",
  respiratory_rate: "respiratory_rate",
  blood_pressure: "blood_pressure",
};

function parseObservations(
  kind: ObservationKind,
  units: string,
  points: unknown[],
): { observations: ParsedObservation[]; ignored: number } {
  const observations: ParsedObservation[] = [];
  let ignored = 0;
  for (const point of points) {
    const measuredAt = isObject(point) ? parseHealthDate(point.date) : null;
    // Un jour seul (« 2026-12-03 ») n'est pas une heure de mesure : pas d'observation inventée à midi.
    if (!isObject(point) || !measuredAt || (typeof point.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(point.date.trim()))) {
      ignored++;
      continue;
    }
    let value: ObservationValue | null;
    if (kind === "blood_pressure") {
      const systolic = num(point.systolic);
      const diastolic = num(point.diastolic);
      // Une prise sans ses deux chiffres n'est pas gardée à moitié.
      value = systolic === null || diastolic === null ? null : toBloodPressure(systolic, diastolic, units);
    } else {
      const qty = num(point.qty);
      value = qty === null ? null : toCanonical(kind, qty, units);
    }
    if (value === null) {
      ignored++;
      continue;
    }
    const origin = typeof point.source === "string" && point.source.trim() ? point.source.trim().slice(0, 120) : null;
    observations.push({ kind, measuredAt, utcOffsetMinutes: parseHealthOffset(point.date), value, origin });
  }
  return { observations, ignored };
}

/** Valeur d'un point convertie dans l'unité de SYLAS ; null si l'unité est inconnue ou la valeur absurde. */
function scalarValue(kind: ScalarMetricKind, qty: number, units: string): number | null {
  const u = units.trim().toLowerCase();
  switch (kind) {
    case "hrv":
      return bounded(u === "s" ? qty * 1000 : qty, 1, 400);
    case "resting_hr":
      return bounded(qty, 20, 220);
    case "weight": {
      const kg = u === "lb" || u === "lbs" ? qty * 0.45359237 : u === "g" ? qty / 1000 : qty;
      return bounded(kg, 20, 400);
    }
    case "steps":
      return bounded(qty, 0, 300_000);
    case "mindful": {
      const minutes = u === "s" || u === "sec" ? qty / 60 : u === "hr" || u === "h" ? qty * 60 : qty;
      return bounded(minutes, 0, 1440);
    }
    case "active_energy":
      return bounded(u === "kj" ? qty / 4.184 : qty, 0, 30_000);
    // Apple Santé ne la reçoit pas : elle vient de l'API de Garmin (src/connectors/garmin.ts).
    case "body_battery":
      return bounded(qty, 0, 100);
    // ml/(kg·min) chez Apple Santé ; la plage humaine va d'environ 10 à 90.
    case "vo2max":
      return bounded(qty, 10, 95);
  }
}

/**
 * Un point de fréquence cardiaque : Health Auto Export donne `Min`, `Avg` et
 * `Max` (données agrégées) ou un seul `qty` (un échantillon). Hors de 20 à
 * 250 bpm, ou dans le désordre, le point est écarté.
 */
function heartRatePoint(point: Record<string, unknown>): { min: number; avg: number; max: number } | null {
  const qty = num(point.qty);
  const avg = num(point.Avg ?? point.avg) ?? qty;
  const min = num(point.Min ?? point.min) ?? avg;
  const max = num(point.Max ?? point.max) ?? avg;
  if (avg === null || min === null || max === null) return null;
  if ([min, avg, max].some((v) => bounded(v, 20, 250) === null) || min > avg || avg > max) return null;
  return { min, avg, max };
}

/** Jour local d'une date (fuseau de SYLAS). */
function dayOf(date: Date, timeZone: string): string {
  return localDate(date, timeZone);
}

/** Jour d'une nuit : une phase qui se termine après 18 h compte pour la nuit suivante. */
function sleepDayOf(end: Date, timeZone: string): string {
  const day = localDate(end, timeZone);
  return zonedParts(end, timeZone).hour >= 18 ? addDays(day, 1) : day;
}

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

type SleepAccumulator = {
  asleep: number;
  inBed: number | null;
  deep: number | null;
  rem: number | null;
  core: number | null;
  awake: number | null;
  start: Date | null;
  end: Date | null;
};

const addOpt = (a: number | null, b: number | null) => (b === null ? a : (a ?? 0) + b);

function parseSleep(points: unknown[], timeZone: string): { nights: Map<string, SleepAccumulator>; ignored: number } {
  const nights = new Map<string, SleepAccumulator>();
  let ignored = 0;
  const night = (day: string) => {
    let acc = nights.get(day);
    if (!acc) {
      acc = { asleep: 0, inBed: null, deep: null, rem: null, core: null, awake: null, start: null, end: null };
      nights.set(day, acc);
    }
    return acc;
  };
  for (const p of points) {
    if (!isObject(p)) {
      ignored++;
      continue;
    }
    if (typeof p.value === "string") {
      // Phases non agrégées : une ligne par phase (Core, Deep, REM, Awake, In Bed…).
      const start = parseHealthDate(p.startDate ?? p.start);
      const end = parseHealthDate(p.endDate ?? p.end);
      const hours = num(p.qty) ?? (start && end ? (end.getTime() - start.getTime()) / 3_600_000 : null);
      if (!end || hours === null || hours < 0 || hours > 24) {
        ignored++;
        continue;
      }
      const acc = night(sleepDayOf(end, timeZone));
      const stage = p.value.toLowerCase();
      if (stage === "in bed") acc.inBed = addOpt(acc.inBed, hours);
      else if (stage === "awake") acc.awake = addOpt(acc.awake, hours);
      else {
        acc.asleep += hours;
        if (stage === "deep") acc.deep = addOpt(acc.deep, hours);
        else if (stage === "rem") acc.rem = addOpt(acc.rem, hours);
        else if (stage === "core") acc.core = addOpt(acc.core, hours);
      }
      if (start && (!acc.start || start < acc.start)) acc.start = start;
      if (!acc.end || end > acc.end) acc.end = end;
      continue;
    }
    // Nuit agrégée (« Summarize Data ») : totalSleep ou asleep, et les phases.
    const asleep = num(p.totalSleep) ?? num(p.asleep);
    const end = parseHealthDate(p.sleepEnd) ?? parseHealthDate(p.inBedEnd);
    const date = parseHealthDate(p.date);
    if (asleep === null || asleep < 0 || asleep > 24 || (!end && !date)) {
      ignored++;
      continue;
    }
    const acc = night(end ? localDate(end, timeZone) : dayOf(date!, timeZone));
    acc.asleep += asleep;
    acc.inBed = addOpt(acc.inBed, num(p.inBed));
    acc.deep = addOpt(acc.deep, num(p.deep));
    acc.rem = addOpt(acc.rem, num(p.rem));
    acc.core = addOpt(acc.core, num(p.core));
    acc.awake = addOpt(acc.awake, num(p.awake));
    const start = parseHealthDate(p.sleepStart) ?? parseHealthDate(p.inBedStart);
    if (start && (!acc.start || start < acc.start)) acc.start = start;
    if (end && (!acc.end || end > acc.end)) acc.end = end;
  }
  return { nights, ignored };
}

/**
 * Transforme un envoi de Health Auto Export en séances et en mesures d'un jour.
 * Plusieurs points d'un même jour sont regroupés : moyenne pour la VFC et le
 * pouls au repos, dernière pesée pour le poids, somme pour les pas, la pleine
 * conscience et l'énergie active.
 */
export function parseHealthExport(body: unknown, options: { timeZone?: string } = {}): ParsedHealthExport {
  const timeZone = options.timeZone ?? TIME_ZONE;
  const data = isObject(body) && isObject(body.data) ? body.data : isObject(body) ? body : {};
  let ignored = 0;
  const details = new Map<string, IgnoredDetail>();
  const note = (name: string, reason: IgnoredReason, unit: string | null, count: number) => {
    if (count <= 0) return;
    ignored += count;
    const clean = name.slice(0, 60) || "sans_nom";
    const key = `${clean}|${reason}`;
    const entry = details.get(key) ?? { name: clean, reason, unit: unit === null ? null : unit.slice(0, 20), count: 0 };
    entry.count += count;
    if (details.size < MAX_IGNORED_DETAILS || details.has(key)) details.set(key, entry);
  };

  const workouts: HealthWorkout[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(data.workouts) ? data.workouts : []) {
    const workout = parseWorkout(raw);
    if (!workout || seen.has(workout.healthId)) {
      note("workouts", "unreadable", null, 1);
      continue;
    }
    seen.add(workout.healthId);
    workouts.push(workout);
  }

  const metrics: DailyMetric[] = [];
  const observationsByKey = new Map<string, ParsedObservation>();
  // Fréquence cardiaque (ADR 0062) : le plus bas, le plus haut et la moyenne des points reçus pour le jour.
  const dayHeartRates = new Map<string, { min: number; max: number; sum: number; samples: number }>();
  const scalars = new Map<string, { kind: ScalarMetricKind; day: string; values: number[]; last: { at: number; value: number } | null }>();
  for (const metric of Array.isArray(data.metrics) ? data.metrics : []) {
    if (!isObject(metric) || typeof metric.name !== "string" || !Array.isArray(metric.data)) {
      note("", "unreadable", null, 1);
      continue;
    }
    const canonical = canonicalMetricName(metric.name);
    const kind = METRIC_NAMES[canonical];
    const observed = OBSERVATION_NAMES[canonical];
    if (observed) {
      const parsed = parseObservations(observed, typeof metric.units === "string" ? metric.units : "", metric.data);
      // Même échantillon deux fois dans l'envoi : le dernier lu l'emporte.
      for (const o of parsed.observations) observationsByKey.set(`${o.kind}|${o.measuredAt.getTime()}`, o);
      // Le poids est aussi une mesure du jour : ses points illisibles sont comptés une fois, plus bas.
      if (!kind) {
        const unit = typeof metric.units === "string" ? metric.units : "";
        note(canonical, acceptsUnit(observed, unit) ? "unreadable" : "unknown_unit", unit, parsed.ignored);
      }
    }
    if (!kind) {
      if (!observed) note(canonical, "unknown_metric", typeof metric.units === "string" ? metric.units : null, metric.data.length || 1);
      continue;
    }
    if (kind === "sleep") {
      const { nights, ignored: skipped } = parseSleep(metric.data, timeZone);
      note(canonical, "unreadable", null, skipped);
      for (const [day, acc] of nights) {
        if (acc.asleep <= 0 && acc.inBed === null) continue;
        metrics.push({
          kind: "sleep",
          day,
          value: {
            asleepHours: round(Math.min(acc.asleep, 24), 2),
            inBedHours: acc.inBed === null ? null : round(acc.inBed, 2),
            deepHours: acc.deep === null ? null : round(acc.deep, 2),
            remHours: acc.rem === null ? null : round(acc.rem, 2),
            coreHours: acc.core === null ? null : round(acc.core, 2),
            awakeHours: acc.awake === null ? null : round(acc.awake, 2),
            start: acc.start?.toISOString() ?? null,
            end: acc.end?.toISOString() ?? null,
          },
        });
      }
      continue;
    }
    const units = typeof metric.units === "string" ? metric.units : "";
    if (kind === "heart_rate") {
      // Battements par minute seulement : une autre unité (battements par seconde…) n'est pas devinée.
      const bpm = ["", "bpm", "count/min", "beats/min"].includes(units.trim().toLowerCase());
      for (const point of metric.data) {
        const date = isObject(point) ? parseHealthDate(point.date) : null;
        const reading = bpm && isObject(point) ? heartRatePoint(point) : null;
        if (!date || !reading) {
          note(canonical, bpm ? "unreadable" : "unknown_unit", units, 1);
          continue;
        }
        const day = dayOf(date, timeZone);
        const acc = dayHeartRates.get(day) ?? { min: reading.min, max: reading.max, sum: 0, samples: 0 };
        acc.min = Math.min(acc.min, reading.min);
        acc.max = Math.max(acc.max, reading.max);
        acc.sum += reading.avg;
        acc.samples++;
        dayHeartRates.set(day, acc);
      }
      continue;
    }
    for (const point of metric.data) {
      const date = isObject(point) ? parseHealthDate(point.date) : null;
      const qty = isObject(point) ? num(point.qty) : null;
      const value = date && qty !== null ? scalarValue(kind, qty, units) : null;
      if (!date || value === null) {
        note(canonical, "unreadable", units, 1);
        continue;
      }
      const day = dayOf(date, timeZone);
      const key = `${kind}|${day}`;
      const entry = scalars.get(key) ?? { kind, day, values: [], last: null };
      entry.values.push(value);
      if (!entry.last || date.getTime() >= entry.last.at) entry.last = { at: date.getTime(), value };
      scalars.set(key, entry);
    }
  }
  for (const [day, acc] of dayHeartRates)
    metrics.push({
      kind: "heart_rate",
      day,
      value: { min: Math.round(acc.min), avg: Math.round(acc.sum / acc.samples), max: Math.round(acc.max), samples: acc.samples },
    });
  for (const entry of scalars.values()) {
    const sum = entry.values.reduce((a, b) => a + b, 0);
    const value =
      entry.kind === "weight" || entry.kind === "vo2max"
        ? round(entry.last!.value, entry.kind === "weight" ? 2 : 1)
        : entry.kind === "hrv" || entry.kind === "resting_hr"
          ? round(sum / entry.values.length, 1)
          : entry.kind === "steps"
            ? Math.round(sum)
            : round(sum, 1);
    metrics.push({ kind: entry.kind, day: entry.day, value });
  }
  metrics.sort((a, b) => a.day.localeCompare(b.day) || a.kind.localeCompare(b.kind));
  const observations = [...observationsByKey.values()].sort(
    (a, b) => a.measuredAt.getTime() - b.measuredAt.getTime() || a.kind.localeCompare(b.kind),
  );
  return { workouts, metrics, observations, ignored, ignoredDetails: [...details.values()] };
}

/** « masse maigre : unité « st » inconnue (1) » : une ligne lisible pour Réglages, sans aucune valeur. */
export function describeIgnored(detail: IgnoredDetail): string {
  const what =
    detail.name === "workouts" ? "séances" : detail.name === "observations" ? "observations" : `« ${detail.name.replaceAll("_", " ")} »`;
  const why =
    detail.reason === "unknown_metric"
      ? "mesure que SYLAS ne suit pas"
      : detail.reason === "unknown_unit"
        ? `unité « ${detail.unit ?? ""} » inconnue pour cette mesure`
        : detail.reason === "removed"
          ? "retirées par toi, non reprises"
          : "date ou valeur illisible, ou hors bornes";
  return `${what} : ${why} (${detail.count})`;
}
