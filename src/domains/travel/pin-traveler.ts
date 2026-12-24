import { createHash } from "node:crypto";
import { daysBetween, isLocalDate } from "../../lib/time";
import { countryCodeFromName, isCountryCode } from "./countries";
import type { PlaceKind } from "./format";
import { haversineKm } from "./geo";

/**
 * Exports de Pin Traveler (atlas personnel, 24/12/2026) : lecture et contrôle,
 * sans base de données. Trois fichiers CSV — épingles (`userPins`), lieux
 * enregistrés (`userPlaces`, même en-tête) et voyages (`userTrips`) — reconnus
 * par leurs COLONNES, jamais par leur nom complet (« userTrips 2.csv » est un
 * export de voyages).
 *
 * Rien n'est deviné : une valeur vide reste inconnue (`null`), une valeur
 * invalide est signalée avec son fichier, sa ligne, sa cause et une correction
 * possible. Le texte importé n'est jamais interprété : ce sont des données.
 *
 * Les exports n'ont pas d'identifiant stable. L'empreinte d'une épingle est
 * « pays | nom normalisé | position » : deux homonymes à des positions
 * différentes (deux villages du même nom) restent deux lieux, et un fichier réordonné
 * donne les mêmes empreintes.
 */

export const MAX_ROWS = 20_000;
/** En dessous : la même épingle posée deux fois (doublon probable) ; au-dessus : deux lieux homonymes. */
export const NEAR_DUPLICATE_KM = 0.5;

export type ExportKind = "pins" | "places" | "trips";
export type Severity = "error" | "warning" | "info";

export type Anomaly = {
  file: string;
  /** Ligne du fichier (1 = l'en-tête) ; `null` : tout le fichier. */
  line: number | null;
  severity: Severity;
  code: string;
  cause: string;
  fix: string;
};

export type ParsedFile = {
  name: string;
  kind: ExportKind | null;
  sha256: string;
  /** Empreinte du contenu trié : le même export réordonné a la même. */
  contentKey: string;
  dataRows: number;
  delimiter: "," | ";" | "\t";
  unknownColumns: string[];
};

export type PinRow = {
  file: string;
  line: number;
  fingerprint: string;
  name: string;
  alias: string | null;
  parent: string | null;
  description: string | null;
  /** Le code tel que la source l'écrit, et le code reconnu (ISO 3166-1 alpha-2). */
  isoRaw: string | null;
  countryCode: string | null;
  localCountry: string | null;
  stateShort: string | null;
  stateLong: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Indication de la source, jamais une distance parcourue. */
  distanceFromHomeM: number | null;
  /** `null` : la source ne le dit pas (champ vide ou invalide). */
  wishlisted: boolean | null;
  visits: number | null;
  savedPlaces: number | null;
  wishlistedPlaces: number | null;
  kind: PlaceKind;
};

export type TripStopRow = {
  line: number;
  /** La même empreinte qu'une épingle au même endroit : c'est ce qui les relie. */
  fingerprint: string;
  name: string;
  countryCode: string | null;
  localCountry: string | null;
  stateShort: string | null;
  stateLong: string | null;
  latitude: number;
  longitude: number;
  arriveOn: string | null;
  leaveOn: string | null;
  /** Nuits annoncées par la source, et nuits calculées par différence de dates. */
  nights: number | null;
  computedNights: number | null;
  description: string | null;
};

export type TripRow = {
  file: string;
  line: number;
  fingerprint: string;
  title: string;
  startsOn: string;
  endsOn: string;
  nights: number;
  description: string | null;
  stops: TripStopRow[];
};

export type PinGroups = {
  /** Lignes strictement identiques (même empreinte) : la première compte. */
  exact: string[][];
  /** Même pays, même nom, à moins de 500 m : une décision est demandée. */
  probable: string[][];
  /** Même nom, positions éloignées : gardés tous. */
  homonyms: string[][];
  /** Même position, noms différents : gardés tous, à sélectionner ensemble sur la carte. */
  superposed: string[][];
};

export type ParsedExport = {
  files: ParsedFile[];
  pins: PinRow[];
  trips: TripRow[];
  anomalies: Anomaly[];
  groups: PinGroups;
};

/** « L’Île », « L'ile » et « l ile » se valent ; les lettres non latines sont gardées. */
export function normName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

// ── Lecture du tableau ────────────────────────────────────────────────

export type Table = { delimiter: "," | ";" | "\t"; rows: { line: number; cells: string[] }[] };

/** Le séparateur qui découpe le plus la première ligne non vide, hors guillemets. */
function detectDelimiter(source: string): "," | ";" | "\t" {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  let seen = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) {
      if (seen) break;
    } else if (!quoted && c in counts) counts[c as keyof typeof counts]++;
    if (c.trim()) seen = true;
  }
  if (counts["\t"] > counts[","] && counts["\t"] >= counts[";"]) return "\t";
  return counts[";"] > counts[","] ? ";" : ",";
}

/**
 * CSV en UTF-8, avec ou sans BOM : virgule, point-virgule ou tabulation,
 * guillemets doublés, champs sur plusieurs lignes, lignes vides ignorées.
 * Chaque ligne garde son numéro dans le fichier (celui de son début).
 */
export function readTable(text: string): Table {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const delimiter = detectDelimiter(source);
  const rows: Table["rows"] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let startLine = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((v) => v.trim() !== "")) rows.push({ line: startLine, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === "\n") line++;
        cell += c;
      }
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && source[i + 1] === "\n") i++;
      endRow();
      line++;
      startLine = line;
    } else cell += c;
  }
  endRow();
  return { delimiter, rows };
}

// ── Valeurs ───────────────────────────────────────────────────────────

const MONTHS: Record<string, number> = {
  jan: 1,
  janv: 1,
  january: 1,
  janvier: 1,
  feb: 2,
  fev: 2,
  fevr: 2,
  february: 2,
  fevrier: 2,
  mar: 3,
  mars: 3,
  march: 3,
  apr: 4,
  avr: 4,
  april: 4,
  avril: 4,
  may: 5,
  mai: 5,
  jun: 6,
  june: 6,
  juin: 6,
  jul: 7,
  juil: 7,
  july: 7,
  juillet: 7,
  aug: 8,
  aou: 8,
  aout: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  septembre: 9,
  oct: 10,
  october: 10,
  octobre: 10,
  nov: 11,
  november: 11,
  novembre: 11,
  dec: 12,
  december: 12,
  decembre: 12,
};

const ymd = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Une date civile, telle qu'elle est écrite : « 2025-09-15 00:00:00 +0000 »
 * est le 15 septembre (le fuseau d'un export ne décale pas un jour de voyage),
 * « 26 Sep 2025 » le 26. « 03/04/2025 » est lu jour/mois et signalé ambigu.
 */
export function parseCivilDate(value: string): { date: string | null; ambiguous: boolean } {
  const v = value.trim();
  if (!v) return { date: null, ambiguous: false };
  const done = (date: string, ambiguous = false) => (isLocalDate(date) ? { date, ambiguous } : { date: null, ambiguous: false });
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(v);
  if (m) return done(`${m[1]}-${m[2]}-${m[3]}`);
  m = /^(\d{1,2})(?:er)?[ .-]+(\p{L}+)\.?[ .,-]+(\d{4})$/u.exec(v);
  if (m) {
    const month = MONTHS[normName(m[2]!)];
    return month ? done(ymd(Number(m[3]), month, Number(m[1]))) : { date: null, ambiguous: false };
  }
  m = /^(\p{L}+)\.? +(\d{1,2}),? +(\d{4})$/u.exec(v);
  if (m) {
    const month = MONTHS[normName(m[1]!)];
    return month ? done(ymd(Number(m[3]), month, Number(m[2]))) : { date: null, ambiguous: false };
  }
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(v);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) return done(ymd(Number(m[3]), b, a));
    if (b > 12 && a <= 12) return done(ymd(Number(m[3]), a, b));
    return done(ymd(Number(m[3]), b, a), a !== b);
  }
  return { date: null, ambiguous: false };
}

type Parsed<T> = { value: T | null; invalid: boolean };

function parseNumber(raw: string): Parsed<number> {
  const v = raw.trim();
  if (!v) return { value: null, invalid: false };
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? { value: n, invalid: false } : { value: null, invalid: true };
}

function parseCount(raw: string): Parsed<number> {
  const v = raw.trim();
  if (!v) return { value: null, invalid: false };
  return /^\d{1,6}$/.test(v) ? { value: Number(v), invalid: false } : { value: null, invalid: true };
}

function parseBoolean(raw: string): Parsed<boolean> {
  const v = raw.trim().toLowerCase();
  if (!v) return { value: null, invalid: false };
  if (["true", "1", "yes", "oui", "vrai"].includes(v)) return { value: true, invalid: false };
  if (["false", "0", "no", "non", "faux"].includes(v)) return { value: false, invalid: false };
  return { value: null, invalid: true };
}

const NATURE = /\b(national park|parc national|loch|lake|lac|falls|chutes|cliffs|falaises|forest|foret)\b/;

/** Pays, région ou ville : dit par la ligne elle-même, jamais par une liste codée en dur. */
function inferKind(
  fileKind: ExportKind,
  name: string,
  iso: string | null,
  localCountry: string | null,
  stateLong: string | null,
): PlaceKind {
  const n = normName(name);
  // La région d'abord : « Scotland » porte le pays « United Kingdom » et sa propre région.
  if (stateLong && normName(stateLong) === n && !(localCountry && normName(localCountry) === n)) return "region";
  if ((localCountry && normName(localCountry) === n) || (iso && countryCodeFromName(name) === iso)) return "country";
  if (NATURE.test(n)) return "nature";
  return fileKind === "places" ? "other" : "city";
}

export function pinFingerprint(countryCode: string | null, name: string, latitude: number | null, longitude: number | null): string {
  const at = latitude === null || longitude === null ? "-|-" : `${latitude.toFixed(5)}|${longitude.toFixed(5)}`;
  return `pt|${countryCode ?? "??"}|${normName(name).slice(0, 200)}|${at}`;
}

export function tripFingerprint(title: string, startsOn: string, endsOn: string): string {
  return `pt-trip|${normName(title).slice(0, 200)}|${startsOn}|${endsOn}`;
}

// ── Reconnaissance des fichiers ───────────────────────────────────────

const PIN_COLUMNS = [
  "name",
  "iso code",
  "local country",
  "alias",
  "state short name",
  "state long name",
  "parent",
  "latitude",
  "longitude",
  "is wishlisted",
  "distance from home (in meters)",
  "# of visits",
  "# of saved places",
  "# of wishlisted places",
  "description",
] as const;
const TRIP_COLUMNS = [
  "name",
  "trip name",
  "start date",
  "end date",
  "nights",
  "iso code",
  "local country",
  "state short name",
  "state long name",
  "latitude",
  "longitude",
  "distance from home (in meters)",
  "description",
] as const;

const column = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

function recognize(fileName: string, header: string[]): ExportKind | null {
  const has = (name: string) => header.includes(name);
  if (!has("name")) return null;
  if (has("start date") && has("end date")) return "trips";
  if (has("latitude") && has("longitude")) return /place/i.test(fileName) ? "places" : "pins";
  return null;
}

type Reader = (name: string) => string;

function clip(value: string, max: number, onClip: () => void): string | null {
  const v = value.trim();
  if (!v) return null;
  if (v.length <= max) return v;
  onClip();
  return v.slice(0, max);
}

function coordinates(
  read: Reader,
  problem: (code: string, cause: string, fix: string, severity?: Severity) => void,
): { latitude: number | null; longitude: number | null } {
  const lat = parseNumber(read("latitude"));
  const lng = parseNumber(read("longitude"));
  const bad =
    lat.invalid ||
    lng.invalid ||
    (lat.value === null) !== (lng.value === null) ||
    (lat.value !== null && Math.abs(lat.value) > 90) ||
    (lng.value !== null && Math.abs(lng.value) > 180);
  if (bad) {
    problem(
      "coordinates_invalid",
      "coordonnées illisibles ou hors du globe (latitude de −90 à 90, longitude de −180 à 180, les deux ensemble)",
      "corrige la position dans Pin Traveler ; le lieu est gardé sans pin sur la carte",
    );
    return { latitude: null, longitude: null };
  }
  return { latitude: lat.value, longitude: lng.value };
}

function country(read: Reader, problem: (code: string, cause: string, fix: string, severity?: Severity) => void) {
  const isoRaw = read("iso code").trim() || null;
  const localCountry = read("local country").trim().slice(0, 160) || null;
  let countryCode: string | null = null;
  if (isoRaw) {
    const upper = isoRaw.toUpperCase();
    if (/^[A-Z]{2}$/.test(upper) && isCountryCode(upper)) countryCode = upper;
  }
  if (!countryCode && localCountry) countryCode = countryCodeFromName(localCountry);
  if (isoRaw && !countryCode)
    problem(
      "country_unknown",
      `code de pays « ${isoRaw.slice(0, 12)} » inconnu`,
      "le lieu est gardé sans pays ; corrige-le ensuite dans Lieux",
    );
  return { isoRaw, countryCode, localCountry };
}

// ── Lecture d'un export ───────────────────────────────────────────────

export type ExportFile = { name: string; text: string };

/** Lit un lot de fichiers ensemble. Pur : aucune base, aucun réseau. */
export function parsePinTravelerExport(input: readonly ExportFile[]): ParsedExport {
  const files: ParsedFile[] = [];
  const pins: PinRow[] = [];
  const trips: TripRow[] = [];
  const anomalies: Anomaly[] = [];

  for (const file of input) {
    const name = file.name.slice(0, 200);
    const table = readTable(file.text);
    const header = (table.rows[0]?.cells ?? []).map(column);
    const kind = recognize(name, header);
    const data = table.rows.slice(1);
    const expected: readonly string[] = kind === "trips" ? TRIP_COLUMNS : PIN_COLUMNS;
    const parsed: ParsedFile = {
      name,
      kind,
      sha256: sha(file.text),
      contentKey: sha(
        data
          .map((r) => r.cells.map((c) => c.trim()).join("\u001f"))
          .sort()
          .join("\u001e"),
      ),
      dataRows: data.length,
      delimiter: table.delimiter,
      unknownColumns: kind ? header.filter((h) => h && !expected.includes(h)) : [],
    };
    files.push(parsed);
    const fileProblem = (severity: Severity, code: string, cause: string, fix: string) =>
      anomalies.push({ file: name, line: null, severity, code, cause, fix });
    if (!kind) {
      fileProblem(
        "error",
        "file_unknown",
        "colonnes non reconnues : ni un export d'épingles ou de lieux (Name, Latitude, Longitude), ni un export de voyages (Name, Start Date, End Date)",
        "exporte à nouveau depuis Pin Traveler, ou retire ce fichier du lot",
      );
      continue;
    }
    if (parsed.unknownColumns.length)
      fileProblem(
        "info",
        "columns_unknown",
        `colonnes inconnues ignorées : ${parsed.unknownColumns.join(", ").slice(0, 300)}`,
        "rien à faire : elles sont gardées telles quelles dans le fichier d'origine",
      );
    if (data.length === 0) {
      fileProblem("info", "file_empty", "aucune ligne de données", "rien n'est importé ni effacé pour ce fichier");
      continue;
    }
    if (data.length > MAX_ROWS) {
      fileProblem("error", "file_too_long", `plus de ${MAX_ROWS} lignes`, "découpe l'export en plusieurs fichiers");
      continue;
    }
    const index = new Map(header.map((h, i) => [h, i]));
    const reader =
      (cells: string[]): Reader =>
      (col) =>
        cells[index.get(col) ?? -1] ?? "";
    if (kind === "trips") readTrips(name, data, reader, trips, anomalies);
    else readPins(name, kind, data, reader, pins, anomalies);
  }
  // Deux épingles du même nom qu'un pays (« Luxembourg », le pays et la ville) : une seule est le pays.
  const countries = new Set<string>();
  for (const pin of pins) {
    if (pin.kind !== "country") continue;
    const key = `${pin.countryCode ?? "??"}|${normName(pin.name)}`;
    if (countries.has(key)) pin.kind = "city";
    countries.add(key);
  }
  return { files, pins, trips, anomalies, groups: groupPins(pins, anomalies) };
}

function readPins(
  file: string,
  kind: ExportKind,
  rows: Table["rows"],
  reader: (cells: string[]) => Reader,
  out: PinRow[],
  anomalies: Anomaly[],
): void {
  for (const row of rows) {
    const read = reader(row.cells);
    const problem = (code: string, cause: string, fix: string, severity: Severity = "warning") =>
      anomalies.push({ file, line: row.line, severity, code, cause, fix });
    const clipped = () => problem("text_clipped", "texte trop long, coupé", "raccourcis-le dans Pin Traveler si la fin compte");
    const name = clip(read("name"), 200, clipped);
    if (!name) {
      problem("name_missing", "ligne sans nom", "donne un nom à l'épingle dans Pin Traveler, puis réimporte", "error");
      continue;
    }
    const { isoRaw, countryCode, localCountry } = country(read, problem);
    const { latitude, longitude } = coordinates(read, problem);
    const wish = parseBoolean(read("is wishlisted"));
    if (wish.invalid)
      problem("wishlist_invalid", "« Is Wishlisted » n'est ni true ni false", "le statut reste inconnu ; l'épingle sera « À confirmer »");
    const counts = {
      visits: parseCount(read("# of visits")),
      savedPlaces: parseCount(read("# of saved places")),
      wishlistedPlaces: parseCount(read("# of wishlisted places")),
    };
    if (counts.visits.invalid || counts.savedPlaces.invalid || counts.wishlistedPlaces.invalid)
      problem("count_invalid", "un compteur n'est pas un nombre entier", "le compteur est ignoré (ni zéro ni une visite)");
    const distance = parseNumber(read("distance from home (in meters)"));
    const stateLong = read("state long name").trim().slice(0, 160) || null;
    out.push({
      file,
      line: row.line,
      fingerprint: pinFingerprint(countryCode, name, latitude, longitude),
      name,
      alias: clip(read("alias"), 200, clipped),
      parent: clip(read("parent"), 200, clipped),
      description: clip(read("description"), 2000, clipped),
      isoRaw,
      countryCode,
      localCountry,
      stateShort: read("state short name").trim().slice(0, 160) || null,
      stateLong,
      latitude,
      longitude,
      distanceFromHomeM: distance.value !== null && distance.value >= 0 ? distance.value : null,
      wishlisted: wish.value,
      visits: counts.visits.value,
      savedPlaces: counts.savedPlaces.value,
      wishlistedPlaces: counts.wishlistedPlaces.value,
      kind: inferKind(kind, name, countryCode, localCountry, stateLong),
    });
  }
}

/**
 * Un export de voyages mêle deux sortes de lignes : l'en-tête d'un voyage
 * (un titre et deux dates, ni pays ni position) et ses étapes (une position).
 * Une étape n'est rattachée qu'à un voyage dont les dates la contiennent ;
 * sinon elle est signalée, jamais rangée d'office dans le dernier voyage.
 */
function readTrips(file: string, rows: Table["rows"], reader: (cells: string[]) => Reader, out: TripRow[], anomalies: Anomaly[]): void {
  let current: TripRow | null = null;
  const named = new Map<string, TripRow>();
  for (const row of rows) {
    const read = reader(row.cells);
    const problem = (code: string, cause: string, fix: string, severity: Severity = "warning") =>
      anomalies.push({ file, line: row.line, severity, code, cause, fix });
    const clipped = () => problem("text_clipped", "texte trop long, coupé", "raccourcis-le dans Pin Traveler si la fin compte");
    const name = clip(read("name"), 200, clipped);
    const tripName = clip(read("trip name"), 200, clipped);
    const start = parseCivilDate(read("start date"));
    const end = parseCivilDate(read("end date"));
    if (start.ambiguous || end.ambiguous)
      problem(
        "date_ambiguous",
        "date ambiguë (jour et mois interchangeables), lue jour/mois",
        "vérifie les dates dans l'aperçu avant de confirmer",
      );
    const hasPosition = read("latitude").trim() !== "" || read("longitude").trim() !== "";
    const hasCountry = read("iso code").trim() !== "" || read("local country").trim() !== "";
    if (!name) {
      problem("name_missing", "ligne sans nom", "donne un nom à l'étape ou au voyage dans Pin Traveler", "error");
      continue;
    }

    if (!hasPosition && !hasCountry) {
      // En-tête d'un voyage : ni une destination de plus, ni une étape en 0,0.
      if (!start.date || !end.date || start.date > end.date) {
        problem(
          "trip_dates_invalid",
          "voyage sans dates lisibles (ou une fin avant le début)",
          "corrige les dates dans Pin Traveler ; les étapes qui suivent attendent ta décision",
          "error",
        );
        current = null;
        continue;
      }
      current = {
        file,
        line: row.line,
        fingerprint: tripFingerprint(tripName ?? name, start.date, end.date),
        title: tripName ?? name,
        startsOn: start.date,
        endsOn: end.date,
        nights: Math.max(0, daysBetween(start.date, end.date)),
        description: clip(read("description"), 2000, clipped),
        stops: [],
      };
      const announced = parseCount(read("nights"));
      if (announced.value !== null && announced.value !== current.nights)
        problem(
          "nights_mismatch",
          `le voyage annonce ${announced.value} nuits, ses dates en donnent ${current.nights}`,
          "les dates font foi ; corrige le voyage dans Pin Traveler si une date est fausse",
        );
      out.push(current);
      named.set(normName(current.title), current);
      continue;
    }

    const { countryCode, localCountry } = country(read, problem);
    const { latitude, longitude } = coordinates(read, problem);
    if (latitude === null || longitude === null) {
      problem(
        "stop_incomplete",
        "étape sans position",
        "complète l'étape dans Pin Traveler ; elle n'est rattachée à aucun voyage",
        "error",
      );
      continue;
    }
    const trip: TripRow | null = tripName ? (named.get(normName(tripName)) ?? null) : current;
    const inside =
      trip !== null &&
      (!start.date || start.date >= trip.startsOn) &&
      (!end.date || end.date <= trip.endsOn) &&
      (!start.date || !end.date || start.date <= end.date);
    if (!trip || !inside) {
      problem(
        "stop_orphan",
        trip ? "étape en dehors des dates du voyage qui la précède" : "étape sans voyage reconnu",
        "elle n'est rattachée à aucun voyage : corrige ses dates ou le voyage dans Pin Traveler, puis réimporte",
        "error",
      );
      continue;
    }
    const announced = parseCount(read("nights"));
    const computed = start.date && end.date ? Math.max(0, daysBetween(start.date, end.date)) : null;
    if (announced.value !== null && computed !== null && announced.value !== computed)
      problem(
        "nights_mismatch",
        `l'étape annonce ${announced.value} nuits, ses dates en donnent ${computed}`,
        "les dates font foi ; corrige l'étape dans Pin Traveler si une date est fausse",
      );
    trip.stops.push({
      line: row.line,
      fingerprint: pinFingerprint(countryCode, name, latitude, longitude),
      name,
      countryCode,
      localCountry,
      stateShort: read("state short name").trim().slice(0, 160) || null,
      stateLong: read("state long name").trim().slice(0, 160) || null,
      latitude,
      longitude,
      arriveOn: start.date,
      leaveOn: end.date,
      nights: announced.value,
      computedNights: computed,
      description: clip(read("description"), 2000, clipped),
    });
  }
}

// ── Doublons, homonymes, repères superposés ───────────────────────────

function groupPins(pins: readonly PinRow[], anomalies: Anomaly[]): PinGroups {
  const groups: PinGroups = { exact: [], probable: [], homonyms: [], superposed: [] };
  const note = (pin: PinRow, severity: Severity, code: string, cause: string, fix: string) =>
    anomalies.push({ file: pin.file, line: pin.line, severity, code, cause, fix });

  const byFingerprint = new Map<string, PinRow[]>();
  for (const pin of pins) byFingerprint.set(pin.fingerprint, [...(byFingerprint.get(pin.fingerprint) ?? []), pin]);
  const unique: PinRow[] = [];
  for (const [fingerprint, same] of byFingerprint) {
    unique.push(same[0]!);
    if (same.length > 1) {
      groups.exact.push([fingerprint]);
      for (const extra of same.slice(1))
        note(extra, "info", "duplicate_exact", `même épingle que la ligne ${same[0]!.line}`, "comptée une seule fois");
    }
  }

  const byName = new Map<string, PinRow[]>();
  for (const pin of unique) {
    const key = `${pin.countryCode ?? "??"}|${normName(pin.name)}`;
    byName.set(key, [...(byName.get(key) ?? []), pin]);
  }
  for (const same of byName.values()) {
    if (same.length < 2) continue;
    const near: PinRow[] = [];
    for (const [i, pin] of same.entries()) {
      const first = same.slice(0, i).find((other) => {
        if (pin.latitude === null || pin.longitude === null || other.latitude === null || other.longitude === null) return false;
        return (
          haversineKm({ latitude: pin.latitude, longitude: pin.longitude }, { latitude: other.latitude, longitude: other.longitude }) <
          NEAR_DUPLICATE_KM
        );
      });
      if (!first) continue;
      if (!near.includes(first)) near.push(first);
      near.push(pin);
      note(
        pin,
        "warning",
        "duplicate_probable",
        `même nom que la ligne ${first.line}, à moins de ${NEAR_DUPLICATE_KM * 1000} m`,
        "choisis : garder les deux, fusionner, ou décider plus tard (par défaut, cette ligne attend)",
      );
    }
    if (near.length) groups.probable.push(near.map((p) => p.fingerprint));
    const apart = same.filter((p) => !near.includes(p) || p === near[0]);
    if (apart.length > 1) {
      groups.homonyms.push(apart.map((p) => p.fingerprint));
      for (const pin of apart.slice(1))
        note(
          pin,
          "info",
          "homonym",
          `même nom que la ligne ${apart[0]!.line}, à un autre endroit`,
          "gardés tous : vérifie leur sorte (pays, ville) dans Lieux",
        );
    }
  }

  const byPosition = new Map<string, PinRow[]>();
  for (const pin of unique) {
    if (pin.latitude === null || pin.longitude === null) continue;
    const key = `${pin.latitude.toFixed(5)}|${pin.longitude.toFixed(5)}`;
    byPosition.set(key, [...(byPosition.get(key) ?? []), pin]);
  }
  for (const same of byPosition.values()) {
    if (same.length < 2) continue;
    groups.superposed.push(same.map((p) => p.fingerprint));
    for (const pin of same.slice(1))
      note(
        pin,
        "info",
        "superposed",
        `même position que « ${same[0]!.name.slice(0, 80)} » (ligne ${same[0]!.line})`,
        "gardés tous : la carte les liste ensemble",
      );
  }
  return groups;
}

/** Les lieux connus qu'un texte nomme (« on loge à… ») : des liens à proposer, jamais une étape. */
export function mentionsIn<T extends { name: string }>(text: string | null, candidates: readonly T[], except: readonly string[] = []): T[] {
  if (!text) return [];
  const haystack = ` ${normName(text)} `;
  const skip = new Set(except.map(normName));
  const seen = new Set<string>();
  const found: T[] = [];
  for (const candidate of candidates) {
    const needle = normName(candidate.name);
    if (needle.length < 4 || skip.has(needle) || seen.has(needle)) continue;
    if (haystack.includes(` ${needle} `)) {
      seen.add(needle);
      found.push(candidate);
    }
  }
  return found;
}
