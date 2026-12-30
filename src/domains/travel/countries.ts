/**
 * Pays (lot 6) : codes ISO 3166-1 alpha-2, nom français affiché par
 * Intl.DisplayNames, et retour au code depuis un nom (Immich donne des noms
 * anglais, Alex écrit en français). Fichier pur.
 */

/** Les 249 codes officiels, plus le Kosovo (XK), d'usage courant. */
export const COUNTRY_CODES: readonly string[] = [
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ",
  "BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR",
  "CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR",
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU",
  "ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ",
  "LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ",
  "MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF",
  "PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI",
  "SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR",
  "TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW",
].flatMap((row) => row.split(" "));

/** Un code ISO 3166-1 alpha-2 vérifié par `isCountryCode`. */
export type CountryCode = string;

const CODES = new Set<string>(COUNTRY_CODES);

export function isCountryCode(value: unknown): value is CountryCode {
  return typeof value === "string" && CODES.has(value);
}

const FRENCH = new Intl.DisplayNames(["fr-BE"], { type: "region" });
const ENGLISH = new Intl.DisplayNames(["en"], { type: "region" });

/** « Japon », « Belgique » ; le code tel quel s'il est inconnu. */
export function countryName(code: string | null | undefined): string {
  if (!code) return "Pays inconnu";
  try {
    return FRENCH.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Codes triés par leur nom français (listes de choix). */
export function countriesByName(): { code: CountryCode; name: string }[] {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** Minuscules, sans accents ni ponctuation : « Côte d’Ivoire » → « cote d ivoire ». */
export function normalizeCountryName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Noms que les deux tables d'Intl ne donnent pas (anciens noms, formes officielles, régions). */
const ALIASES: Record<string, CountryCode> = {
  "united states of america": "US",
  usa: "US",
  "u s a": "US",
  "united states": "US",
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  "czech republic": "CZ",
  "republic of korea": "KR",
  "korea republic of": "KR",
  korea: "KR",
  "democratic people s republic of korea": "KP",
  "russian federation": "RU",
  turkey: "TR",
  turquie: "TR",
  "ivory coast": "CI",
  "holy see": "VA",
  vatican: "VA",
  "vatican city": "VA",
  macedonia: "MK",
  swaziland: "SZ",
  burma: "MM",
  myanmar: "MM",
  "republic of the congo": "CG",
  "congo brazzaville": "CG",
  congo: "CG",
  "democratic republic of the congo": "CD",
  "dr congo": "CD",
  "congo kinshasa": "CD",
  "bosnia and herzegovina": "BA",
  palestine: "PS",
  "state of palestine": "PS",
  "viet nam": "VN",
  vietnam: "VN",
  laos: "LA",
  "lao people s democratic republic": "LA",
  syria: "SY",
  "syrian arab republic": "SY",
  iran: "IR",
  "iran islamic republic of": "IR",
  moldova: "MD",
  "republic of moldova": "MD",
  tanzania: "TZ",
  "united republic of tanzania": "TZ",
  bolivia: "BO",
  "bolivia plurinational state of": "BO",
  venezuela: "VE",
  "venezuela bolivarian republic of": "VE",
  taiwan: "TW",
  "taiwan province of china": "TW",
  "brunei darussalam": "BN",
  "cape verde": "CV",
  "cabo verde": "CV",
  "east timor": "TL",
  "timor leste": "TL",
  micronesia: "FM",
  "federated states of micronesia": "FM",
  "the netherlands": "NL",
  holland: "NL",
  "hong kong": "HK",
  macao: "MO",
  macau: "MO",
  "the bahamas": "BS",
  "the gambia": "GM",
  reunion: "RE",
  curacao: "CW",
  "aland islands": "AX",
  "saint martin": "MF",
  "sint maarten": "SX",
  "kingdom of belgium": "BE",
  belgie: "BE",
  belgien: "BE",
  deutschland: "DE",
  espana: "ES",
  italia: "IT",
  nederland: "NL",
  osterreich: "AT",
  schweiz: "CH",
  suisse: "CH",
  svizzera: "CH",
  nippon: "JP",
};

let byName: Map<string, CountryCode> | null = null;

function nameTable(): Map<string, CountryCode> {
  if (byName) return byName;
  const table = new Map<string, CountryCode>();
  for (const code of COUNTRY_CODES) {
    table.set(code.toLowerCase(), code);
    for (const names of [ENGLISH, FRENCH]) {
      try {
        const name = names.of(code);
        if (name) table.set(normalizeCountryName(name), code);
      } catch {
        // Un code que la table d'Intl ne connaît pas : reste trouvable par son code.
      }
    }
  }
  for (const [alias, code] of Object.entries(ALIASES)) table.set(normalizeCountryName(alias), code);
  byName = table;
  return table;
}

/** « Lisbonne, Portugal » → ville et pays ; « Portugal » → le pays seul. Sert à rapprocher un voyage du carnet. */
export function destinationPlace(text: string): { city: string | null; countryCode: CountryCode | null } {
  const parts = text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const whole = countryCodeFromName(text);
  if (whole) return { city: null, countryCode: whole };
  const country = parts.length > 1 ? countryCodeFromName(parts[parts.length - 1]) : null;
  return { city: parts[0] ?? null, countryCode: country };
}

/** « Japan », « Japon », « jp » → « JP » ; null si le nom n'évoque aucun pays connu. */
export function countryCodeFromName(name: string | null | undefined): CountryCode | null {
  if (!name) return null;
  const trimmed = name.trim();
  if (/^[A-Za-z]{2}$/.test(trimmed) && isCountryCode(trimmed.toUpperCase())) return trimmed.toUpperCase();
  return nameTable().get(normalizeCountryName(trimmed)) ?? null;
}
