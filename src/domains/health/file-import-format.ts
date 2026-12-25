import { z } from "zod";
import { isLocalDate, isLocalTime, zonedTimeToInstant } from "../../lib/time";
import {
  isLimbKind,
  MEASURES,
  OBSERVATION_KINDS,
  SEGMENTS,
  toBloodPressure,
  toCanonical,
  type ObservationKind,
  type ObservationValue,
  type Segment,
} from "./catalog";

/**
 * Import d'un fichier de mesures (lot B) : lecture d'un CSV, description de
 * ses colonnes SANS leurs valeurs, et plan d'import d'après une correspondance
 * qu'Alex donne colonne par colonne. Fonctions pures, sans dépendance à Node :
 * le navigateur s'en sert pour décrire le fichier, le serveur refait tout.
 *
 * Rien n'est deviné : une colonne n'est importée que si Alex dit ce qu'elle
 * mesure et dans quelle unité ; une ligne sans heure n'est gardée que s'il
 * donne lui-même l'heure à utiliser ; une valeur illisible ou hors bornes est
 * écartée et comptée.
 */
export const MAX_IMPORT_CHARS = 1_000_000;
export const MAX_IMPORT_ROWS = 20_000;
export const MAX_IMPORT_COLUMNS = 60;

export type CsvTable = { headers: string[]; rows: string[][]; delimiter: string };

/** Le séparateur le plus fréquent de la première ligne, hors guillemets. */
function detectDelimiter(line: string): string {
  let best = ",";
  let bestCount = -1;
  for (const candidate of [";", ",", "\t"]) {
    let count = 0;
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === candidate && !quoted) count++;
    }
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** Lit un CSV (virgule, point-virgule ou tabulation ; guillemets doublés ; BOM). Lève une erreur lisible s'il est trop grand. */
export function parseCsv(text: string): CsvTable {
  if (text.length > MAX_IMPORT_CHARS) throw new RangeError("fichier trop grand (1 Mo au plus)");
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = detectDelimiter(source.split("\n", 1)[0] ?? "");
  const lines: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      lines.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    lines.push(row);
  }
  const filled = lines.filter((r) => r.some((c) => c.trim() !== ""));
  if (filled.length < 2) throw new RangeError("fichier vide : il faut une ligne de titres et au moins une ligne de mesures");
  const headers = filled[0]!.map((h) => h.trim().slice(0, 80));
  if (headers.length > MAX_IMPORT_COLUMNS) throw new RangeError(`trop de colonnes (${MAX_IMPORT_COLUMNS} au plus)`);
  if (filled.length - 1 > MAX_IMPORT_ROWS) throw new RangeError(`trop de lignes (${MAX_IMPORT_ROWS} au plus)`);
  return { headers, rows: filled.slice(1).map((r) => headers.map((_, i) => (r[i] ?? "").trim())), delimiter };
}

/** « 72,4 », « 72.4 », « 1 234,5 » → nombre ; `null` pour tout le reste (pas d'unité collée, pas de texte). */
export function parseNumber(cell: string): number | null {
  const text = cell.replace(/[\s\u00A0\u202F]/g, "");
  if (!/^-?\d+([.,]\d+)?$/.test(text)) return null;
  const value = Number(text.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

export const DATE_FORMATS = { iso: "2026-12-03", dmy: "03/12/2026", mdy: "12/03/2026" } as const;
export type DateFormat = keyof typeof DATE_FORMATS;

/** Jour et heure éventuelle d'une cellule, selon le format qu'Alex a indiqué ; `null` si elle ne le suit pas. */
export function parseDateCell(cell: string, format: DateFormat): { day: string; time: string | null } | null {
  const text = cell.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(text);
  const slash = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(text);
  let day: string;
  let hour: string | undefined;
  let minute: string | undefined;
  if (format === "iso" && iso) {
    day = `${iso[1]}-${iso[2]}-${iso[3]}`;
    [hour, minute] = [iso[4], iso[5]];
  } else if (format !== "iso" && slash) {
    const [d, m] = format === "dmy" ? [slash[1]!, slash[2]!] : [slash[2]!, slash[1]!];
    day = `${slash[3]}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    [hour, minute] = [slash[4], slash[5]];
  } else return null;
  if (!isLocalDate(day)) return null;
  const time = hour !== undefined && minute !== undefined ? `${hour.padStart(2, "0")}:${minute}` : null;
  return time !== null && !isLocalTime(time) ? null : { day, time };
}

export type ColumnShape = "date" | "number" | "text" | "empty";
export type ColumnSummary = { index: number; header: string; filled: number; shape: ColumnShape };

/** Ce qu'on peut dire d'une colonne sans montrer une seule valeur : son titre, combien de cellules remplies, à quoi elles ressemblent. */
export function describeColumns(table: CsvTable): ColumnSummary[] {
  return table.headers.map((header, index) => {
    const cells = table.rows.map((r) => r[index] ?? "").filter((c) => c !== "");
    const numbers = cells.filter((c) => parseNumber(c) !== null).length;
    const dates = cells.filter((c) => (["iso", "dmy", "mdy"] as const).some((f) => parseDateCell(c, f) !== null)).length;
    const shape: ColumnShape = !cells.length
      ? "empty"
      : dates >= cells.length * 0.8
        ? "date"
        : numbers >= cells.length * 0.8
          ? "number"
          : "text";
    return { index, header, filled: cells.length, shape };
  });
}

/** Unités proposées par unité du catalogue (toutes converties par `toCanonical`). */
export const IMPORT_UNITS: Record<string, readonly string[]> = {
  kg: ["kg", "lb", "g"],
  cm: ["cm", "m", "in"],
  "%": ["%"],
  "kg/m²": ["kg/m²"],
  "/min": ["/min"],
  "kcal/j": ["kcal", "kJ"],
  indice: ["count"],
  mmHg: ["mmHg", "kPa"],
};
export const unitsFor = (kind: ObservationKind): readonly string[] => IMPORT_UNITS[MEASURES[kind].unit] ?? [];

const column = z
  .number()
  .int()
  .min(0)
  .max(MAX_IMPORT_COLUMNS - 1);
const scalarKinds = OBSERVATION_KINDS.filter((k) => k !== "blood_pressure") as [ObservationKind, ...ObservationKind[]];

export const importMappingSchema = z
  .object({
    dateColumn: column,
    dateFormat: z.enum(["iso", "dmy", "mdy"]),
    /** Colonne de l'heure, si elle est séparée de la date. */
    timeColumn: column.nullable().default(null),
    /** Heure qu'Alex choisit pour les lignes qui n'en ont pas ; `null` : ces lignes sont écartées. */
    defaultTime: z
      .string()
      .nullable()
      .default(null)
      .refine((v) => v === null || isLocalTime(v), "heure attendue : HH:MM"),
    columns: z
      .array(
        z.object({
          index: column,
          kind: z.enum(scalarKinds),
          unit: z.string().max(10),
          /** Le membre mesuré par cette colonne (« masse maigre du bras gauche ») ; vide : le corps entier. */
          segment: z.enum(SEGMENTS as [Segment, ...Segment[]]).default(""),
        }),
      )
      .max(MAX_IMPORT_COLUMNS),
    pressure: z
      .object({ systolic: column, diastolic: column, unit: z.enum(["mmHg", "kPa"]) })
      .nullable()
      .default(null),
    /** Nom de l'appareil ou de l'application d'où vient le fichier, tel qu'Alex le note. */
    origin: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .default(null)
      .transform((v) => v || null),
  })
  .refine((m) => m.columns.length > 0 || m.pressure !== null, "choisis au moins une colonne de mesure")
  .refine(
    (m) => new Set(m.columns.map((c) => `${c.kind}|${c.segment}`)).size === m.columns.length,
    "une même mesure est choisie pour deux colonnes",
  )
  .refine((m) => m.columns.every((c) => c.segment === "" || isLimbKind(c.kind)), "cette mesure n'existe pas par membre")
  .refine((m) => m.columns.every((c) => unitsFor(c.kind).includes(c.unit)), "unité inconnue pour une des mesures");
export type ImportMapping = z.output<typeof importMappingSchema>;

export type PlannedObservation = { kind: ObservationKind; segment: Segment; measuredAt: Date; value: ObservationValue };
export type IgnoredReason = "date" | "no_time" | "future" | "value";
export const IGNORED_LABELS: Record<IgnoredReason, string> = {
  date: "date illisible dans le format indiqué",
  no_time: "pas d'heure, et aucune heure choisie pour ces lignes",
  future: "date à venir",
  value: "valeur illisible, hors bornes, ou tension sans ses deux chiffres",
};

export type ImportPlan = {
  rows: number;
  observations: PlannedObservation[];
  /** Cellules de mesure vides : ni importées ni comptées comme une erreur. */
  empty: number;
  ignored: Record<IgnoredReason, number>;
};

/** Ce que l'import écrirait, d'après la correspondance : aucune écriture, aucune supposition. */
export function planImport(table: CsvTable, mapping: ImportMapping, now: Date = new Date()): ImportPlan {
  const plan: ImportPlan = { rows: table.rows.length, observations: [], empty: 0, ignored: { date: 0, no_time: 0, future: 0, value: 0 } };
  const seen = new Map<string, PlannedObservation>();
  for (const row of table.rows) {
    const date = parseDateCell(row[mapping.dateColumn] ?? "", mapping.dateFormat);
    if (!date) {
      plan.ignored.date++;
      continue;
    }
    const separate = mapping.timeColumn === null ? null : /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(row[mapping.timeColumn] ?? "");
    const time = separate ? `${separate[1]!.padStart(2, "0")}:${separate[2]}` : (date.time ?? mapping.defaultTime);
    if (!time || !isLocalTime(time)) {
      plan.ignored.no_time++;
      continue;
    }
    const measuredAt = zonedTimeToInstant(date.day, time);
    if (measuredAt.getTime() > now.getTime() + 60_000) {
      plan.ignored.future++;
      continue;
    }
    const keep = (kind: ObservationKind, value: ObservationValue | null, segment: Segment = "") => {
      if (value === null) plan.ignored.value++;
      // Même mesure du même membre au même instant deux fois dans le fichier : la dernière ligne l'emporte.
      else seen.set(`${kind}|${segment}|${measuredAt.getTime()}`, { kind, segment, measuredAt, value });
    };
    for (const c of mapping.columns) {
      const cell = row[c.index] ?? "";
      if (cell === "") {
        plan.empty++;
        continue;
      }
      const qty = parseNumber(cell);
      keep(
        c.kind,
        qty === null
          ? null
          : toCanonical(c.kind as Exclude<ObservationKind, "blood_pressure">, qty, c.unit === "kJ" ? "kj" : c.unit, c.segment),
        c.segment,
      );
    }
    if (mapping.pressure) {
      const [s, d] = [row[mapping.pressure.systolic] ?? "", row[mapping.pressure.diastolic] ?? ""];
      if (s === "" && d === "") plan.empty++;
      else {
        const [sys, dia] = [parseNumber(s), parseNumber(d)];
        keep("blood_pressure", sys === null || dia === null ? null : toBloodPressure(sys, dia, mapping.pressure.unit));
      }
    }
  }
  plan.observations = [...seen.values()].sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime() || a.kind.localeCompare(b.kind));
  return plan;
}
