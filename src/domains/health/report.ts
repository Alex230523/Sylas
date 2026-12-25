import type { Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { addDays } from "../../lib/time";
import {
  dailyValues,
  isBloodPressure,
  MEASURES,
  NATURE_LABELS,
  OBSERVATION_KINDS,
  type ObservationKind,
  type ObservationValue,
} from "./catalog";
import { METRIC_LABELS, METRIC_UNITS, type MetricKind } from "./measures";
import { preferAuthority, readAuthority } from "./authority";
import { readMetric } from "./metrics";
import { readObservations, type Observation } from "./observations";

/**
 * Rapport de suivi (ADR 0061) : ce qui a été mesuré sur une semaine ou un mois,
 * face à la période d'avant. Calculé sur place, par des règles écrites, sans
 * IA ; lu dans la zone santé seulement ; rien n'est stocké.
 *
 * Le rapport DÉCRIT : nombre de jours mesurés, moyenne, étendue, écart,
 * provenance. Il ne conseille rien et ne classe rien. Sous `MIN_DAYS` jours
 * mesurés, une période n'a pas de moyenne comparée.
 */
export const REPORT_PERIODS = { semaine: 7, mois: 30 } as const;
export type ReportPeriod = keyof typeof REPORT_PERIODS;
export const isReportPeriod = (value: string | undefined): value is ReportPeriod => !!value && value in REPORT_PERIODS;

/** En dessous, une moyenne ne se compare pas à celle d'avant. */
export const MIN_DAYS = 3;

/** Mesures du jour reprises, et ce que vaut « la valeur de la période » : une moyenne, ou la dernière (où l'on en est). */
const DAILY: { kind: MetricKind; mode: "mean" | "last" }[] = [
  { kind: "sleep", mode: "mean" },
  { kind: "hrv", mode: "mean" },
  { kind: "resting_hr", mode: "mean" },
  // ADR 0062 : la moyenne du jour ; son plus bas et son plus haut restent dans Santé › Mesures.
  { kind: "heart_rate", mode: "mean" },
  { kind: "steps", mode: "mean" },
  { kind: "active_energy", mode: "mean" },
  { kind: "mindful", mode: "mean" },
  { kind: "body_battery", mode: "mean" },
  { kind: "vo2max", mode: "last" },
  { kind: "weight", mode: "last" },
];

export type DayValue = { day: string; value: number };

export type ReportLine = {
  key: string;
  label: string;
  unit: string;
  /** « moyenne » des jours mesurés, ou « dernière » valeur. */
  mode: "mean" | "last";
  /** Mesure, estimation, calcul ou indice d'une marque ; vide pour les mesures du jour d'origine. */
  nature: string;
  measuredDays: number;
  periodDays: number;
  value: number | null;
  min: number | null;
  max: number | null;
  firstDay: string | null;
  lastDay: string | null;
  previous: { value: number; measuredDays: number } | null;
  /** Écart avec la période d'avant ; `null` s'il manque des jours d'un côté. Pour un pourcentage, des points. */
  delta: number | null;
  /** D'où viennent les valeurs de la période (source d'entrée et appareil s'il est connu). */
  origins: string[];
};

export type PressureLine = { at: Date; systolic: number; diastolic: number; origin: string };

export type HealthReport = {
  period: ReportPeriod;
  from: string;
  to: string;
  previousFrom: string;
  lines: ReportLine[];
  pressures: PressureLine[];
  /** Points à vérifier : des constats techniques, jamais un avis. */
  checks: string[];
};

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const round = (n: number) => Math.round(n * 100) / 100;

/** Une ligne du rapport depuis des valeurs par jour (triées ou non) couvrant la période et celle d'avant. */
export function reportLine(
  spec: { key: string; label: string; unit: string; mode: "mean" | "last"; nature?: string; origins?: string[] },
  points: readonly DayValue[],
  bounds: { previousFrom: string; from: string; to: string; periodDays: number },
): ReportLine {
  const sorted = [...points].sort((a, b) => a.day.localeCompare(b.day));
  const current = sorted.filter((p) => p.day >= bounds.from && p.day <= bounds.to);
  const before = sorted.filter((p) => p.day >= bounds.previousFrom && p.day < bounds.from);
  const pick = (list: DayValue[]) => (spec.mode === "last" ? list.at(-1)!.value : mean(list.map((p) => p.value)));
  const value = current.length ? round(pick(current)) : null;
  // Une dernière valeur se compare dès qu'il y en a une de chaque côté ; une moyenne demande assez de jours.
  const enough = (list: DayValue[]) => (spec.mode === "last" ? list.length >= 1 : list.length >= MIN_DAYS);
  const previous = before.length ? { value: round(pick(before)), measuredDays: before.length } : null;
  return {
    key: spec.key,
    label: spec.label,
    unit: spec.unit,
    mode: spec.mode,
    nature: spec.nature ?? "",
    measuredDays: current.length,
    periodDays: bounds.periodDays,
    value,
    min: current.length ? round(Math.min(...current.map((p) => p.value))) : null,
    max: current.length ? round(Math.max(...current.map((p) => p.value))) : null,
    firstDay: current[0]?.day ?? null,
    lastDay: current.at(-1)?.day ?? null,
    previous,
    delta: value !== null && previous && enough(current) && enough(before) ? round(value - previous.value) : null,
    origins: spec.origins ?? [],
  };
}

const ENTRY: Record<Observation["source"], string> = {
  apple_health: "Apple Santé",
  garmin: "Garmin",
  file: "Fichier importé",
  manual: "Saisie",
};
export const originLabel = (o: Pick<Observation, "source" | "origin">) =>
  o.source === "manual" ? ENTRY.manual : `${ENTRY[o.source]} · ${o.origin ?? "appareil non précisé"}`;

/** Constats techniques sur les observations de la période : rien n'est corrigé ni interprété, seulement signalé. */
export function reportChecks(observations: readonly Observation[], from: string, to: string): string[] {
  const checks: string[] = [];
  const inPeriod = observations.filter((o) => o.day >= from && o.day <= to && o.segment === "");
  for (const kind of OBSERVATION_KINDS) {
    const labels = [...new Set(inPeriod.filter((o) => o.kind === kind).map(originLabel))];
    if (labels.length > 1) {
      checks.push(
        `${MEASURES[kind].label} : ${labels.length} provenances sur la période (${labels.join(" ; ")}). Deux appareils ne mesurent pas de la même façon : un écart peut venir du changement.`,
      );
    }
  }
  const bySession = new Map<string, Observation[]>();
  for (const o of inPeriod) if (o.sessionId) bySession.set(o.sessionId, [...(bySession.get(o.sessionId) ?? []), o]);
  let impossible = 0;
  for (const session of bySession.values()) {
    const weight = session.find((o) => o.kind === "weight")?.value;
    const lean = session.find((o) => o.kind === "lean_mass")?.value;
    if (typeof weight === "number" && typeof lean === "number" && lean >= weight) impossible++;
  }
  if (impossible)
    checks.push(
      `${impossible} pesée(s) où la masse maigre égale ou dépasse le poids : une unité ou un réglage de la balance est à vérifier.`,
    );
  return checks;
}

/** Assemble le rapport depuis des mesures déjà déchiffrées (fonction pure). */
export function buildReport(
  period: ReportPeriod,
  today: string,
  daily: ReadonlyMap<MetricKind, readonly DayValue[]>,
  observations: readonly Observation[],
): HealthReport {
  const periodDays = REPORT_PERIODS[period];
  const from = addDays(today, -(periodDays - 1));
  const previousFrom = addDays(from, -periodDays);
  const bounds = { previousFrom, from, to: today, periodDays };
  const lines: ReportLine[] = [];
  for (const d of DAILY) {
    const points = daily.get(d.kind) ?? [];
    const label = d.kind === "heart_rate" ? `${METRIC_LABELS.heart_rate} (moyenne du jour)` : METRIC_LABELS[d.kind];
    const line = reportLine({ key: d.kind, label, unit: METRIC_UNITS[d.kind], mode: d.mode }, points, bounds);
    if (line.measuredDays || line.previous) lines.push(line);
  }
  const whole = observations.filter((o) => o.segment === "");
  for (const kind of OBSERVATION_KINDS) {
    // Le poids du jour est déjà une ligne ; la tension a son tableau (elle ne se moyenne pas).
    if (kind === "weight" || kind === "blood_pressure") continue;
    const ofKind = whole.filter((o) => o.kind === kind);
    if (!ofKind.length) continue;
    const points = dailyValues(kind as ObservationKind, ofKind).flatMap((p) =>
      typeof p.value === "number" ? [{ day: p.day, value: p.value }] : [],
    );
    const origins = [...new Set(ofKind.filter((o) => o.day >= from && o.day <= today).map(originLabel))];
    const def = MEASURES[kind];
    const line = reportLine(
      {
        key: kind,
        label: def.label,
        unit: def.unit,
        mode: def.aggregation === "mean" ? "mean" : "last",
        nature: NATURE_LABELS[def.nature],
        origins,
      },
      points,
      bounds,
    );
    if (line.measuredDays || line.previous) lines.push(line);
  }
  const pressures = whole
    .filter((o): o is Observation & { value: Exclude<ObservationValue, number> } => o.kind === "blood_pressure" && isBloodPressure(o.value))
    .filter((o) => o.day >= from && o.day <= today)
    .map((o) => ({ at: o.measuredAt, systolic: o.value.systolic, diastolic: o.value.diastolic, origin: originLabel(o) }));
  return { period, from, to: today, previousFrom, lines, pressures, checks: reportChecks(observations, from, today) };
}

/** Lit et déchiffre ce qu'il faut pour un rapport (zone santé : l'appelant a vérifié la connexion récente). */
export async function loadHealthReport(db: Queryable, keyring: Keyring, period: ReportPeriod, today: string): Promise<HealthReport> {
  const previousFrom = addDays(today, -(2 * REPORT_PERIODS[period] - 1));
  const daily = new Map<MetricKind, DayValue[]>();
  for (const d of DAILY) {
    if (d.kind === "sleep") {
      daily.set(
        "sleep",
        (await readMetric(db, keyring, "sleep", previousFrom, today)).map((p) => ({ day: p.day, value: p.value.asleepHours })),
      );
    } else if (d.kind === "heart_rate") {
      daily.set(
        "heart_rate",
        (await readMetric(db, keyring, "heart_rate", previousFrom, today)).map((p) => ({ day: p.day, value: p.value.avg })),
      );
    } else {
      daily.set(d.kind, await readMetric(db, keyring, d.kind, previousFrom, today));
    }
  }
  // ADR 0065 : la valeur du jour vient de la source qui fait foi quand elle a mesuré ce jour-là.
  const observations = preferAuthority(
    await readObservations(db, keyring, { from: previousFrom, to: today }),
    await readAuthority(db, keyring),
  );
  return buildReport(period, today, daily, observations);
}

const cell = (value: string | number | null) => {
  const text = value === null ? "" : typeof value === "number" ? String(value).replace(".", ",") : value;
  // Un tableur ne doit jamais prendre une cellule pour une formule.
  const safe = /^[=+\-@\t\r]/.test(text) && typeof value !== "number" ? `'${text}` : text;
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** Le rapport en CSV (point-virgule, virgule décimale : s'ouvre tel quel dans un tableur en français). */
export function reportToCsv(report: HealthReport): string {
  const rows: (string | number | null)[][] = [
    [
      "Mesure",
      "Unité",
      "Nature",
      "Valeur",
      "Moyenne ou dernière",
      "Jours mesurés",
      "Jours de la période",
      "Minimum",
      "Maximum",
      "Première",
      "Dernière",
      "Période d'avant",
      "Jours mesurés avant",
      "Écart",
      "Provenance",
    ],
  ];
  for (const l of report.lines) {
    rows.push([
      l.label,
      l.unit,
      l.nature,
      l.value,
      l.mode === "mean" ? "moyenne" : "dernière",
      l.measuredDays,
      l.periodDays,
      l.min,
      l.max,
      l.firstDay,
      l.lastDay,
      l.previous?.value ?? null,
      l.previous?.measuredDays ?? null,
      l.delta,
      l.origins.join(" | "),
    ]);
  }
  for (const p of report.pressures) {
    rows.push([
      "Tension",
      "mmHg",
      "mesure",
      `${p.systolic}/${p.diastolic}`,
      "prise",
      null,
      null,
      null,
      null,
      p.at.toISOString(),
      null,
      null,
      null,
      null,
      p.origin,
    ]);
  }
  return `\uFEFF${rows.map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
}
