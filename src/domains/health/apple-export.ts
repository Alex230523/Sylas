/**
 * Lecture de l'export complet de l'app Santé d'Apple (demande d'Alex du 30/12/2026).
 *
 * Sur l'iPhone : app Santé › photo de profil › « Exporter toutes les données de santé ». L'archive
 * contient `export.xml` (souvent plusieurs centaines de Mo : un `<Record …/>` par échantillon, puis les
 * `<Workout>`), et `workout-routes/*.gpx` (le tracé de chaque séance de plein air).
 *
 * Ce fichier est PUR et sans dépendance : il tourne dans le navigateur, où l'export est ouvert. Rien de
 * l'archive ne part vers SYLAS tel quel. Le lecteur reçoit le texte par morceaux (`push`), garde seulement
 * ce que SYLAS suit, et rend (`finish`) des totaux par jour, des observations à leur heure et des séances.
 * `exportBatches` les écrit ensuite au format de Health Auto Export, celui que SYLAS reçoit déjà chaque
 * jour (src/domains/sport/health-export.ts) : mêmes règles, mêmes unités, même dédoublonnage.
 *
 * Choix assumés :
 * - pas et énergie active : l'export donne chaque échantillon de chaque source (iPhone, montre, apps),
 *   qui se recouvrent. L'app Santé les dédoublonne par priorité de source ; ici, pour chaque jour, on
 *   garde la source qui a le plus gros total. Jamais la somme des sources : elle compterait deux fois ;
 * - un jour se lit dans la date écrite (« 2026-12-03 07:12:45 +0100 » → 3 décembre) : l'heure locale
 *   de l'appareil au moment de la mesure, sans calcul de fuseau ;
 * - fréquence cardiaque : le plus bas, la moyenne et le plus haut de chaque jour, jamais les points ;
 * - sommeil : compté, pas importé (les phases de plusieurs sources se recouvrent : lot à part) ;
 * - tout type que SYLAS ne suit pas est compté sous son nom, sans aucune valeur.
 */

/** Un total ou une valeur par jour (date locale AAAA-MM-JJ). */
export type AppleDaily = Map<string, number>;

export type AppleObservation = {
  /** Nom de la mesure au format de Health Auto Export (`weight_body_mass`, `height`…). */
  metric: string;
  units: string;
  /** La date telle qu'Apple l'écrit, avec son décalage. */
  date: string;
  qty: number;
  source: string | null;
};

export type ApplePressure = { date: string; systolic: number; diastolic: number; source: string | null };

export type AppleWorkout = {
  /** Identifiant stable d'un import à l'autre : le type et le début. */
  id: string;
  /** « Running », « Functional Strength Training »… : le type d'Apple, lisible. */
  name: string;
  source: string | null;
  start: string;
  end: string | null;
  durationSeconds: number | null;
  distance: { qty: number; units: string } | null;
  energy: { qty: number; units: string } | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  elevationUp: { qty: number; units: string } | null;
  temperature: { qty: number; units: string } | null;
  indoor: boolean | null;
  /** Chemin du tracé dans l'archive (« /workout-routes/route_….gpx »), s'il y en a un. */
  routePath: string | null;
};

export type AppleDailyHeart = { min: number; max: number; sum: number; samples: number };

export type AppleExportSummary = {
  exportDate: string | null;
  firstDay: string | null;
  lastDay: string | null;
  /** Nombre d'échantillons lus, gardés ou non. */
  records: number;
  steps: AppleDaily;
  activeEnergyKcal: AppleDaily;
  mindfulMinutes: AppleDaily;
  heartRate: Map<string, AppleDailyHeart>;
  /** Mesures du jour envoyées point par point (le récepteur en fait la moyenne ou garde la dernière). */
  scalars: AppleObservation[];
  observations: AppleObservation[];
  pressures: ApplePressure[];
  workouts: AppleWorkout[];
  /** Nuits de sommeil vues (jours distincts), pas importées. */
  sleepDays: number;
  /** Types non suivis par SYLAS : nom court d'Apple → nombre d'échantillons. */
  ignored: Map<string, number>;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) =>
  text.includes("&")
    ? text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
        if (code[0] === "#") {
          const point = code[1] === "x" || code[1] === "X" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
          return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
        }
        return ENTITIES[code.toLowerCase()] ?? whole;
      })
    : text;

const ATTRIBUTE = /([A-Za-z_][\w:.-]*)="([^"]*)"/g;
function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of tag.matchAll(ATTRIBUTE)) out[match[1]!] = decode(match[2]!);
  return out;
}

const finite = (value: string | undefined): number | null => {
  if (value === undefined || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const DAY = /^\d{4}-\d{2}-\d{2}/;
const dayOf = (date: string | undefined) => (date && DAY.test(date) ? date.slice(0, 10) : null);
const sourceOf = (a: Record<string, string>) => a.sourceName?.trim().slice(0, 120) || null;

/** Quantités gardées comme observations horodatées : type d'Apple → nom de Health Auto Export. */
const OBSERVED: Record<string, string> = {
  BodyMass: "weight_body_mass",
  BodyFatPercentage: "body_fat_percentage",
  BodyMassIndex: "body_mass_index",
  LeanBodyMass: "lean_body_mass",
  Height: "height",
  WaistCircumference: "waist_circumference",
  OxygenSaturation: "blood_oxygen_saturation",
  RespiratoryRate: "respiratory_rate",
};
/** Mesures du jour envoyées point par point. */
const SCALAR: Record<string, string> = {
  RestingHeartRate: "resting_heart_rate",
  HeartRateVariabilitySDNN: "heart_rate_variability",
  VO2Max: "vo2_max",
};
/** Apple écrit un pourcentage comme une fraction (0,184 pour 18,4 %). */
const FRACTIONS = new Set(["BodyFatPercentage", "OxygenSaturation"]);

const toKcal = (qty: number, unit: string | undefined): number | null => {
  const u = (unit ?? "").toLowerCase();
  if (u === "kcal" || u === "cal") return qty;
  if (u === "kj") return qty / 4.184;
  return null;
};

/** « HKWorkoutActivityTypeFunctionalStrengthTraining » → « Functional Strength Training ». */
export function workoutName(activityType: string): string {
  const bare = activityType.replace(/^HKWorkoutActivityType/, "");
  return (bare.replace(/([a-z])([A-Z])/g, "$1 $2").trim() || "Workout").slice(0, 120);
}

/** Valeur d'une métadonnée écrite avec son unité : « 12345 cm », « 50 degF ». */
function measured(value: string | undefined): { qty: number; units: string } | null {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*([A-Za-z°%]*)\s*$/.exec(value ?? "");
  return match ? { qty: Number(match[1]), units: match[2]! } : null;
}

export class AppleExportReader {
  private buffer = "";
  private records = 0;
  private exportDate: string | null = null;
  private firstDay: string | null = null;
  private lastDay: string | null = null;
  private readonly stepsBySource = new Map<string, Map<string, number>>();
  private readonly energyBySource = new Map<string, Map<string, number>>();
  private readonly mindful = new Map<string, number>();
  private readonly heart = new Map<string, AppleDailyHeart>();
  private readonly scalars: AppleObservation[] = [];
  private readonly observations: AppleObservation[] = [];
  private readonly systolic = new Map<string, { qty: number; source: string | null }>();
  private readonly diastolic = new Map<string, number>();
  private readonly workouts: AppleWorkout[] = [];
  private readonly sleep = new Set<string>();
  private readonly ignored = new Map<string, number>();
  private current: AppleWorkout | null = null;

  /** Reçoit un morceau du fichier ; une balise coupée attend le morceau suivant. */
  push(chunk: string): void {
    this.buffer = this.buffer ? this.buffer + chunk : chunk;
    let at = 0;
    for (;;) {
      const open = this.buffer.indexOf("<", at);
      if (open < 0) {
        at = this.buffer.length;
        break;
      }
      const close = this.tagEnd(open);
      if (close < 0) {
        at = open;
        break;
      }
      this.tag(this.buffer.slice(open, close + 1));
      at = close + 1;
    }
    this.buffer = this.buffer.slice(at);
  }

  /** La fin d'une balise : le premier « > » hors des guillemets ; -1 si la balise n'est pas entière. */
  private tagEnd(open: number): number {
    let from = open + 1;
    for (;;) {
      const close = this.buffer.indexOf(">", from);
      if (close < 0) return -1;
      const quote = this.buffer.indexOf('"', from);
      if (quote < 0 || quote > close) return close;
      const end = this.buffer.indexOf('"', quote + 1);
      if (end < 0) return -1;
      from = end + 1;
    }
  }

  private see(day: string | null) {
    if (!day) return;
    if (!this.firstDay || day < this.firstDay) this.firstDay = day;
    if (!this.lastDay || day > this.lastDay) this.lastDay = day;
  }

  private tag(tag: string): void {
    if (tag.startsWith("<Record ")) return this.record(tag);
    if (tag.startsWith("<Workout ")) {
      this.current = this.workout(attributes(tag));
      if (tag.endsWith("/>")) this.endWorkout();
      return;
    }
    if (tag.startsWith("</Workout")) return this.endWorkout();
    if (this.current) {
      if (tag.startsWith("<WorkoutStatistics ")) return this.statistics(attributes(tag));
      if (tag.startsWith("<MetadataEntry ")) return this.metadata(attributes(tag));
      if (tag.startsWith("<FileReference ")) {
        const path = attributes(tag).path;
        if (path && /\.gpx$/i.test(path)) this.current.routePath = path;
      }
      return;
    }
    if (tag.startsWith("<ExportDate ")) this.exportDate = attributes(tag).value ?? null;
  }

  private addDaily(table: Map<string, Map<string, number>>, source: string | null, day: string, value: number) {
    const key = source ?? "";
    let days = table.get(key);
    if (!days) table.set(key, (days = new Map()));
    days.set(day, (days.get(day) ?? 0) + value);
  }

  private record(tag: string): void {
    this.records++;
    const type = /\stype="([^"]+)"/.exec(tag)?.[1] ?? "";
    const short = type.replace(/^HK(?:Quantity|Category|Data)Type(?:Identifier)?/, "");
    const a = () => attributes(tag);
    if (short === "StepCount" || short === "ActiveEnergyBurned") {
      const r = a();
      const day = dayOf(r.startDate);
      const raw = finite(r.value);
      const value = raw === null ? null : short === "StepCount" ? raw : toKcal(raw, r.unit);
      if (!day || value === null || value < 0) return this.skip(short);
      this.see(day);
      this.addDaily(short === "StepCount" ? this.stepsBySource : this.energyBySource, sourceOf(r), day, value);
      return;
    }
    if (short === "HeartRate") {
      const r = a();
      const day = dayOf(r.startDate);
      const bpm = finite(r.value);
      if (!day || bpm === null || bpm < 20 || bpm > 250 || (r.unit && r.unit !== "count/min")) return this.skip(short);
      this.see(day);
      const acc = this.heart.get(day) ?? { min: bpm, max: bpm, sum: 0, samples: 0 };
      acc.min = Math.min(acc.min, bpm);
      acc.max = Math.max(acc.max, bpm);
      acc.sum += bpm;
      acc.samples++;
      this.heart.set(day, acc);
      return;
    }
    if (short === "MindfulSession") {
      const r = a();
      const day = dayOf(r.startDate);
      const minutes = r.startDate && r.endDate ? (dateMs(r.endDate) - dateMs(r.startDate)) / 60_000 : Number.NaN;
      if (!day || !Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) return this.skip(short);
      this.see(day);
      this.mindful.set(day, (this.mindful.get(day) ?? 0) + minutes);
      return;
    }
    if (short === "SleepAnalysis") {
      const day = dayOf(a().endDate);
      if (day) this.sleep.add(day);
      return;
    }
    if (short === "BloodPressureSystolic" || short === "BloodPressureDiastolic") {
      const r = a();
      const qty = finite(r.value);
      if (!r.startDate || qty === null || (r.unit && r.unit !== "mmHg")) return this.skip(short);
      this.see(dayOf(r.startDate));
      if (short === "BloodPressureSystolic") this.systolic.set(r.startDate, { qty, source: sourceOf(r) });
      else this.diastolic.set(r.startDate, qty);
      return;
    }
    const observed = OBSERVED[short];
    const scalar = SCALAR[short];
    if (observed || scalar) {
      const r = a();
      const raw = finite(r.value);
      if (!dayOf(r.startDate) || raw === null) return this.skip(short);
      this.see(dayOf(r.startDate));
      const fraction = FRACTIONS.has(short) && r.unit === "%" && raw <= 1;
      (observed ? this.observations : this.scalars).push({
        metric: (observed ?? scalar)!,
        units: r.unit ?? "",
        date: r.startDate!,
        qty: fraction ? raw * 100 : raw,
        source: sourceOf(r),
      });
      return;
    }
    this.skip(short || "sans_type");
  }

  private skip(name: string) {
    this.ignored.set(name, (this.ignored.get(name) ?? 0) + 1);
  }

  private workout(a: Record<string, string>): AppleWorkout | null {
    const start = a.startDate;
    if (!start || !dayOf(start)) return null;
    const type = a.workoutActivityType ?? "";
    const duration = finite(a.duration);
    const unit = (a.durationUnit ?? "min").toLowerCase();
    const factor = unit === "s" || unit === "sec" ? 1 : unit === "hr" || unit === "h" ? 3600 : 60;
    const distance = finite(a.totalDistance);
    const energy = finite(a.totalEnergyBurned);
    return {
      id: `apple-export:${type.replace(/^HKWorkoutActivityType/, "")}:${start}`.slice(0, 200),
      name: workoutName(type),
      source: sourceOf(a),
      start,
      end: a.endDate && dayOf(a.endDate) ? a.endDate : null,
      durationSeconds: duration !== null && duration >= 0 ? Math.round(duration * factor) : null,
      // Anciens exports : la distance et l'énergie sont sur la séance ; les récents, dans ses statistiques.
      distance: distance !== null && distance > 0 ? { qty: distance, units: a.totalDistanceUnit ?? "km" } : null,
      energy: energy !== null && energy > 0 ? { qty: energy, units: a.totalEnergyBurnedUnit ?? "kcal" } : null,
      avgHeartRate: null,
      maxHeartRate: null,
      elevationUp: null,
      temperature: null,
      indoor: null,
      routePath: null,
    };
  }

  private statistics(a: Record<string, string>) {
    const w = this.current!;
    const type = (a.type ?? "").replace(/^HKQuantityTypeIdentifier/, "");
    const sum = finite(a.sum);
    if (type.startsWith("Distance") && sum !== null && sum > 0) w.distance = { qty: sum, units: a.unit ?? "km" };
    else if (type === "ActiveEnergyBurned" && sum !== null && sum > 0) w.energy = { qty: sum, units: a.unit ?? "kcal" };
    else if (type === "HeartRate") {
      w.avgHeartRate = finite(a.average);
      w.maxHeartRate = finite(a.maximum);
    }
  }

  private metadata(a: Record<string, string>) {
    const w = this.current!;
    if (a.key === "HKIndoorWorkout") w.indoor = a.value === "1";
    else if (a.key === "HKElevationAscended") {
      const m = measured(a.value);
      if (m) w.elevationUp = m.units.toLowerCase() === "cm" ? { qty: m.qty / 100, units: "m" } : m;
    } else if (a.key === "HKWeatherTemperature") {
      const m = measured(a.value);
      if (m) w.temperature = m;
    }
  }

  private endWorkout() {
    if (this.current) {
      this.see(dayOf(this.current.start));
      this.workouts.push(this.current);
    }
    this.current = null;
  }

  /** La source qui a le plus gros total ce jour-là : jamais la somme des sources, qui se recouvrent. */
  private bestSource(table: Map<string, Map<string, number>>): AppleDaily {
    const out: AppleDaily = new Map();
    for (const days of table.values()) for (const [day, value] of days) if (value > (out.get(day) ?? 0)) out.set(day, value);
    return out;
  }

  finish(): AppleExportSummary {
    const pressures: ApplePressure[] = [];
    for (const [date, s] of this.systolic) {
      const d = this.diastolic.get(date);
      // Une prise sans ses deux chiffres n'est pas gardée à moitié.
      if (d === undefined) this.skip("BloodPressureSystolic");
      else pressures.push({ date, systolic: s.qty, diastolic: d, source: s.source });
    }
    for (const date of this.diastolic.keys()) if (!this.systolic.has(date)) this.skip("BloodPressureDiastolic");
    return {
      exportDate: this.exportDate,
      firstDay: this.firstDay,
      lastDay: this.lastDay,
      records: this.records,
      steps: this.bestSource(this.stepsBySource),
      activeEnergyKcal: this.bestSource(this.energyBySource),
      mindfulMinutes: this.mindful,
      heartRate: this.heart,
      scalars: this.scalars,
      observations: this.observations,
      pressures,
      workouts: this.workouts,
      sleepDays: this.sleep.size,
      ignored: this.ignored,
    };
  }
}

/** « 2026-12-03 07:12:45 +0100 » → millisecondes ; NaN si illisible. */
function dateMs(value: string): number {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*(?:([+-]\d{2}):?(\d{2})|Z)?$/.exec(value.trim());
  if (!m) return Number.NaN;
  return new Date(`${m[1]}T${m[2]!.length === 5 ? `${m[2]}:00` : m[2]}${m[3] ? `${m[3]}:${m[4]}` : "Z"}`).getTime();
}

/** Un point d'un tracé, au format que SYLAS reçoit de Health Auto Export. */
export type RoutePoint = { latitude: number; longitude: number; altitude: number | null; timestamp: string | null };

/** Au-delà, SYLAS ne garde pas plus de points (même borne que la réception quotidienne) : on en garde un sur n. */
export const ROUTE_MAX_POINTS = 20_000;

/** Lit un tracé GPX de l'export (`<trkpt lat lon><ele><time>`). Un point illisible est sauté. */
export function parseAppleRoute(gpx: string): RoutePoint[] {
  const points: RoutePoint[] = [];
  const POINT = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;
  for (const match of gpx.matchAll(POINT)) {
    const a = attributes(match[1]!);
    const latitude = finite(a.lat);
    const longitude = finite(a.lon);
    if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
    if (latitude === 0 && longitude === 0) continue;
    const altitude = finite(/<ele>([^<]*)<\/ele>/.exec(match[2]!)?.[1]);
    const timestamp = /<time>([^<]*)<\/time>/.exec(match[2]!)?.[1]?.trim() ?? null;
    points.push({ latitude, longitude, altitude, timestamp });
  }
  if (points.length <= ROUTE_MAX_POINTS) return points;
  const step = Math.ceil(points.length / ROUTE_MAX_POINTS);
  const thinned = points.filter((_, index) => index % step === 0);
  if (thinned.at(-1) !== points.at(-1)) thinned.push(points.at(-1)!);
  return thinned;
}

/** Les familles qu'Alex coche avant d'importer. */
export const APPLE_FAMILIES = ["steps", "energy", "body", "heart", "mindful", "workouts"] as const;
export type AppleFamily = (typeof APPLE_FAMILIES)[number];
export const APPLE_FAMILY_LABELS: Record<AppleFamily, string> = {
  steps: "Pas",
  energy: "Énergie active",
  body: "Poids, taille et mesures du corps",
  heart: "Cœur : pouls au repos, VFC, fréquence cardiaque, VO2 max",
  mindful: "Pleine conscience",
  workouts: "Séances de sport, avec leur tracé",
};

/** Ce que chaque famille contient dans cet export : jours, mesures ou séances. */
export function familyCounts(summary: AppleExportSummary): Record<AppleFamily, number> {
  return {
    steps: summary.steps.size,
    energy: summary.activeEnergyKcal.size,
    body: summary.observations.length + summary.pressures.length,
    heart: summary.scalars.length + summary.heartRate.size,
    mindful: summary.mindfulMinutes.size,
    workouts: summary.workouts.length,
  };
}

type Metric = { name: string; units: string; data: unknown[] };

/** Midi UTC : le même jour à Bruxelles, été comme hiver. */
const noon = (day: string) => `${day} 12:00:00 +0000`;

function dailyMetric(name: string, units: string, days: AppleDaily): Metric[] {
  const data = [...days].filter(([, qty]) => qty > 0).map(([day, qty]) => ({ date: noon(day), qty: Math.round(qty * 10) / 10 }));
  return data.length ? [{ name, units, data }] : [];
}

/** Les mesures des familles choisies, au format de Health Auto Export, par lots de `size` points au plus. */
export function metricBatches(
  summary: AppleExportSummary,
  families: readonly AppleFamily[],
  size = 1500,
): { data: { metrics: Metric[] } }[] {
  const metrics: Metric[] = [];
  if (families.includes("steps")) metrics.push(...dailyMetric("step_count", "count", summary.steps));
  if (families.includes("energy")) metrics.push(...dailyMetric("active_energy", "kcal", summary.activeEnergyKcal));
  if (families.includes("mindful")) metrics.push(...dailyMetric("mindful_minutes", "min", summary.mindfulMinutes));
  if (families.includes("heart")) {
    const data = [...summary.heartRate].map(([day, h]) => ({
      date: noon(day),
      Min: Math.round(h.min),
      Avg: Math.round(h.sum / h.samples),
      Max: Math.round(h.max),
    }));
    if (data.length) metrics.push({ name: "heart_rate", units: "count/min", data });
  }
  if (families.includes("heart")) {
    // Pouls au repos et VFC : la moyenne du jour ; VO2 max : la dernière valeur du jour. Un point par jour, pour
    // qu'un jour ne soit jamais coupé entre deux lots.
    const days = new Map<string, { metric: string; units: string; day: string; sum: number; count: number; last: number }>();
    for (const o of [...summary.scalars].sort((a, b) => a.date.localeCompare(b.date))) {
      const key = `${o.metric}|${o.units}|${o.date.slice(0, 10)}`;
      const acc = days.get(key) ?? { metric: o.metric, units: o.units, day: o.date.slice(0, 10), sum: 0, count: 0, last: o.qty };
      acc.sum += o.qty;
      acc.count++;
      acc.last = o.qty;
      days.set(key, acc);
    }
    const byMetric = new Map<string, Metric>();
    for (const d of days.values()) {
      const key = `${d.metric}|${d.units}`;
      let metric = byMetric.get(key);
      if (!metric) byMetric.set(key, (metric = { name: d.metric, units: d.units, data: [] }));
      metric.data.push({ date: noon(d.day), qty: d.metric === "vo2_max" ? d.last : Math.round((d.sum / d.count) * 10) / 10 });
    }
    metrics.push(...byMetric.values());
  }
  if (families.includes("body")) {
    const byMetric = new Map<string, Metric>();
    for (const o of summary.observations) {
      const key = `${o.metric}|${o.units}`;
      let metric = byMetric.get(key);
      if (!metric) byMetric.set(key, (metric = { name: o.metric, units: o.units, data: [] }));
      metric.data.push({ date: o.date, qty: o.qty, ...(o.source ? { source: o.source } : {}) });
    }
    metrics.push(...byMetric.values());
    if (summary.pressures.length) {
      metrics.push({
        name: "blood_pressure",
        units: "mmHg",
        data: summary.pressures.map((p) => ({
          date: p.date,
          systolic: p.systolic,
          diastolic: p.diastolic,
          ...(p.source ? { source: p.source } : {}),
        })),
      });
    }
  }
  // Découpe en lots de `size` points : chaque point est déjà un jour entier ou une mesure à son heure.
  const flat = metrics.flatMap((metric) => metric.data.map((point) => ({ metric, point })));
  const batches: { data: { metrics: Metric[] } }[] = [];
  for (let at = 0; at < flat.length; at += size) {
    const part = new Map<Metric, unknown[]>();
    for (const { metric, point } of flat.slice(at, at + size)) {
      const data = part.get(metric) ?? [];
      data.push(point);
      part.set(metric, data);
    }
    batches.push({ data: { metrics: [...part].map(([metric, data]) => ({ name: metric.name, units: metric.units, data })) } });
  }
  return batches;
}

/** Une séance au format de Health Auto Export (version 2), avec son tracé s'il a été lu. */
export function workoutPayload(w: AppleWorkout, route: RoutePoint[] | null): Record<string, unknown> {
  return {
    id: w.id,
    name: w.name,
    start: w.start,
    ...(w.end ? { end: w.end } : {}),
    ...(w.durationSeconds !== null ? { duration: w.durationSeconds } : {}),
    ...(w.distance ? { distance: w.distance } : {}),
    ...(w.energy ? { activeEnergyBurned: w.energy } : {}),
    ...(w.avgHeartRate !== null ? { avgHeartRate: { qty: w.avgHeartRate, units: "bpm" } } : {}),
    ...(w.maxHeartRate !== null ? { maxHeartRate: { qty: w.maxHeartRate, units: "bpm" } } : {}),
    ...(w.elevationUp ? { elevationUp: w.elevationUp } : {}),
    ...(w.temperature ? { temperature: w.temperature } : {}),
    ...(w.indoor !== null ? { isIndoor: w.indoor } : {}),
    ...(route && route.length >= 2 ? { route } : {}),
  };
}
