/**
 * Mesures d'Apple Santé (lot 5) : types, unités, libellés. Fonctions pures,
 * sans dépendance à Node. Les valeurs sont chiffrées en base (metrics.ts) et
 * ne s'affichent que dans la zone santé (/sante/mesures).
 */
export type SleepValue = {
  asleepHours: number;
  inBedHours: number | null;
  deepHours: number | null;
  remHours: number | null;
  coreHours: number | null;
  awakeHours: number | null;
  /** Coucher et réveil (ISO 8601), si Apple Santé les donne. */
  start: string | null;
  end: string | null;
};

export type ScalarMetricKind = "hrv" | "resting_hr" | "weight" | "steps" | "mindful" | "active_energy" | "body_battery" | "vo2max";
export type MetricKind = "sleep" | ScalarMetricKind;

export const METRIC_KINDS: readonly MetricKind[] = [
  "sleep",
  "hrv",
  "resting_hr",
  "weight",
  "steps",
  "mindful",
  "active_energy",
  "body_battery",
  "vo2max",
];

/** Une valeur par jour et par mesure (le jour du réveil pour une nuit). */
export type DailyMetric = { kind: ScalarMetricKind; day: string; value: number } | { kind: "sleep"; day: string; value: SleepValue };

export const METRIC_LABELS: Record<MetricKind, string> = {
  sleep: "Sommeil",
  hrv: "Variabilité cardiaque",
  resting_hr: "Pouls au repos",
  weight: "Poids",
  steps: "Pas",
  mindful: "Pleine conscience",
  active_energy: "Énergie active",
  // Lot 20 : la plus haute Body Battery du jour (Garmin), le plus souvent celle du réveil.
  body_battery: "Body Battery",
  // Plan unique 12 : la VO2 max estimée par la montre (Apple Santé), la dernière du jour.
  vo2max: "VO2 max",
};

/** Unité de chaque mesure telle que SYLAS la garde (les conversions sont faites à la réception). */
export const METRIC_UNITS: Record<MetricKind, string> = {
  sleep: "h",
  hrv: "ms",
  resting_hr: "bpm",
  weight: "kg",
  steps: "pas",
  mindful: "min",
  active_energy: "kcal",
  body_battery: "/ 100",
  vo2max: "ml/kg/min",
};

const ONE_DECIMAL = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 });
const INTEGER = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 0 });

/** 6.75 → « 6 h 45 ». */
export function formatHours(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return "—";
  const minutes = Math.round(hours * 60);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** Valeur lisible d'une mesure scalaire : « 72,4 kg », « 9 812 pas », « 54 bpm ». */
export function formatMetric(kind: ScalarMetricKind, value: number): string {
  const unit = METRIC_UNITS[kind];
  const text = kind === "weight" || kind === "vo2max" ? ONE_DECIMAL.format(value) : INTEGER.format(value);
  return `${text} ${unit}`;
}
