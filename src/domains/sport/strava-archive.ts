import { normalizeSport, type Sport } from "./format";

/**
 * L'archive Strava d'Alex (Strava › Paramètres › Mon compte › Télécharger
 * ou supprimer votre compte › « Demander votre archive ») : un dossier avec
 * `activities.csv` et `activities/` (une trace par activité). C'est l'export
 * de ses propres données, pas une lecture par l'API : la règle des 7 jours
 * de l'API Strava (ADR 0028) ne s'y applique pas (ADR 0028, complément du
 * 17 décembre).
 *
 * Fonctions pures : la lecture du fichier et l'écriture en base sont dans
 * `scripts/import-strava-archive.ts` et `treks.ts`.
 */
export type StravaArchiveActivity = {
  stravaId: string;
  name: string;
  /** Type Strava d'origine (« Hike », « Walk », « Randonnée »…). */
  type: string;
  sport: Sport;
  description: string | null;
  startedAt: Date;
  elapsedSeconds: number | null;
  movingSeconds: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  calories: number | null;
  temperatureC: number | null;
  /** Chemin de la trace dans l'archive (« activities/123.gpx.gz »), si Strava en a une. */
  filename: string | null;
};

/** CSV avec guillemets (champs multilignes compris) → lignes de cellules. Excel en français sépare par « ; ». */
export function parseCsv(text: string, separator = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

// prettier-ignore
const MONTHS: Record<string, number> = {
  jan: 0, janv: 0, january: 0, janvier: 0,
  feb: 1, fev: 1, fevr: 1, february: 1, fevrier: 1,
  mar: 2, mars: 2, march: 2,
  apr: 3, avr: 3, april: 3, avril: 3,
  may: 4, mai: 4,
  jun: 5, juin: 5, june: 5,
  jul: 6, juil: 6, july: 6, juillet: 6,
  aug: 7, aou: 7, august: 7, aout: 7,
  sep: 8, sept: 8, september: 8, septembre: 8,
  oct: 9, october: 9, octobre: 9,
  nov: 10, november: 10, novembre: 10,
  dec: 11, december: 11, decembre: 11,
};

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\./g, "");

/**
 * « Jan 5, 2023, 9:12:45 AM » (anglais), « 5 janv. 2023, 09:12:45 »
 * (français) ou ISO. Strava écrit ces dates en UTC.
 */
export function parseStravaDate(value: string): Date | null {
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    const d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text.replace(" ", "T")}Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const en = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s*([AaPp][Mm])?$/.exec(text);
  const fr = /^(\d{1,2})\s+([\p{L}.]+)\s+(\d{4}),?\s+(?:à\s+)?(\d{1,2}):(\d{2}):(\d{2})$/u.exec(text);
  let parts: { month: string; day: string; year: string; h: string; mi: string; s: string; ampm?: string } | null = null;
  if (en) parts = { month: en[1]!, day: en[2]!, year: en[3]!, h: en[4]!, mi: en[5]!, s: en[6]!, ampm: en[7] };
  else if (fr) parts = { day: fr[1]!, month: fr[2]!, year: fr[3]!, h: fr[4]!, mi: fr[5]!, s: fr[6]! };
  if (!parts) return null;
  const month = MONTHS[fold(parts.month)];
  if (month === undefined) return null;
  let hour = Number(parts.h);
  if (parts.ampm) {
    const pm = parts.ampm.toLowerCase() === "pm";
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
  }
  const d = new Date(Date.UTC(Number(parts.year), month, Number(parts.day), hour, Number(parts.mi), Number(parts.s)));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Nombre écrit à l'anglaise ou à la française (« 1,234.5 », « 12,5 »). */
function parseNumber(value: string | undefined): number | null {
  if (value === undefined) return null;
  const text = value.trim();
  if (!text) return null;
  let normalized = text.replace(/\s/g, "");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(normalized)) normalized = normalized.replace(/,/g, "");
  else normalized = normalized.replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/**
 * Index des colonnes par nom. Strava répète « Elapsed Time » et « Distance » :
 * la première en unités d'affichage (km), la seconde en unités de base
 * (secondes, mètres). On garde toutes les positions.
 */
function columns(header: string[]): Map<string, number[]> {
  const map = new Map<string, number[]>();
  header.forEach((name, i) => {
    const key = fold(name.trim());
    map.set(key, [...(map.get(key) ?? []), i]);
  });
  return map;
}

const NAMES = {
  id: ["activity id", "id de l'activite"],
  date: ["activity date", "date de l'activite"],
  name: ["activity name", "nom de l'activite"],
  type: ["activity type", "type d'activite"],
  description: ["activity description", "description de l'activite"],
  elapsed: ["elapsed time", "temps ecoule"],
  moving: ["moving time", "temps de deplacement"],
  distance: ["distance"],
  gain: ["elevation gain", "denivele positif"],
  calories: ["calories"],
  temperature: ["weather temperature", "temperature"],
  filename: ["filename", "nom du fichier"],
} as const;

/**
 * `activities.csv` → activités. `types` filtre sur le sport normalisé
 * (randonnée par défaut) ; une ligne illisible est comptée, pas fatale.
 */
export function parseActivitiesCsv(
  text: string,
  options: { sports?: readonly Sport[] } = {},
): { activities: StravaArchiveActivity[]; skipped: number; ignored: number } {
  const rows = parseCsv(text);
  const header = rows.shift();
  if (!header) return { activities: [], skipped: 0, ignored: 0 };
  const cols = columns(header);
  const find = (names: readonly string[]) => names.flatMap((n) => cols.get(n) ?? []);
  const idx = Object.fromEntries(Object.entries(NAMES).map(([k, names]) => [k, find(names)])) as Record<keyof typeof NAMES, number[]>;
  if (!idx.id.length || !idx.date.length) throw new Error("activities.csv : colonnes « Activity ID » et « Activity Date » introuvables");
  const sports = new Set(options.sports ?? ["hiking"]);
  const activities: StravaArchiveActivity[] = [];
  let skipped = 0;
  let ignored = 0;
  for (const row of rows) {
    const get = (k: keyof typeof NAMES, which: "first" | "last" = "first") => {
      const positions = idx[k];
      const i = which === "first" ? positions[0] : positions.at(-1);
      return i === undefined ? undefined : row[i];
    };
    const id = get("id")?.trim();
    const startedAt = parseStravaDate(get("date") ?? "");
    if (!id || !/^\d{1,20}$/.test(id) || !startedAt) {
      ignored++;
      continue;
    }
    const type = (get("type") ?? "").trim() || "Activité";
    const sport = normalizeSport(type);
    if (!sports.has(sport)) {
      skipped++;
      continue;
    }
    // Seconde colonne « Distance » en mètres ; sans elle, la première est en km.
    const distanceM = idx.distance.length > 1 ? parseNumber(get("distance", "last")) : mul(parseNumber(get("distance")), 1000);
    const name = (get("name") ?? "").trim().slice(0, 120) || type;
    const file = (get("filename") ?? "").trim();
    activities.push({
      stravaId: id,
      name,
      type,
      sport,
      description: (get("description") ?? "").trim().slice(0, 4000) || null,
      startedAt,
      elapsedSeconds: round(parseNumber(get("elapsed", "last"))),
      movingSeconds: round(parseNumber(get("moving"))),
      distanceM: round(distanceM),
      elevationGainM: round(parseNumber(get("gain"))),
      calories: round(parseNumber(get("calories"))),
      temperatureC: oneDecimal(parseNumber(get("temperature", "first"))),
      filename: file && /^activities\/[\w.-]+$/.test(file) ? file : null,
    });
  }
  return { activities, skipped, ignored };
}

const mul = (n: number | null, k: number) => (n === null ? null : n * k);
const round = (n: number | null) => (n === null || n < 0 ? null : Math.round(n));
const oneDecimal = (n: number | null) => (n === null || n < -60 || n > 60 ? null : Math.round(n * 10) / 10);
