import { COUNTRY_CODES } from "./countries";

/**
 * Continent de chaque code de pays (atlas, statistiques). Référentiel : le
 * découpage M49 des Nations unies, sur les 249 codes ISO 3166-1 et le Kosovo.
 * Conséquences à connaître : Chypre, la Turquie, la Géorgie, l'Arménie et
 * l'Azerbaïdjan sont en Asie ; la Russie en Europe ; l'Amérique centrale et
 * les Caraïbes en Amérique du Nord. Un pourcentage affiché cite toujours ce
 * référentiel et son dénominateur. Fichier pur.
 */
export const CONTINENTS = ["africa", "antarctica", "asia", "europe", "north_america", "oceania", "south_america"] as const;
export type Continent = (typeof CONTINENTS)[number];

export const CONTINENT_LABELS: Record<Continent, string> = {
  africa: "Afrique",
  antarctica: "Antarctique",
  asia: "Asie",
  europe: "Europe",
  north_america: "Amérique du Nord",
  oceania: "Océanie",
  south_america: "Amérique du Sud",
};

const TABLE: Record<Continent, string> = {
  africa:
    "DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW IO",
  antarctica: "AQ BV GS HM TF",
  asia: "AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE",
  europe:
    "AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG HU IS IE IM IT JE XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB VA AX",
  north_america:
    "AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VI",
  oceania: "AS AU CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV UM VU WF CC CX",
  south_america: "AR BO BR CL CO EC FK GF GY PY PE SR UY VE",
};

const BY_CODE = new Map<string, Continent>();
for (const continent of CONTINENTS) for (const code of TABLE[continent].split(" ")) BY_CODE.set(code, continent);

export function continentOf(code: string | null | undefined): Continent | null {
  return code ? (BY_CODE.get(code) ?? null) : null;
}

/** Les codes d'un continent, dans l'ordre de `COUNTRY_CODES`. */
export function countriesOf(continent: Continent): string[] {
  return COUNTRY_CODES.filter((code) => BY_CODE.get(code) === continent);
}

/** Les 27 États membres de l'Union européenne (depuis le 1er février 2020). */
export const EU_MEMBERS: readonly string[] = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" ");
