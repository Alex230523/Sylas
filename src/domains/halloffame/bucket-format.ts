/**
 * Détails d'une destination de la bucket list, repris de la « Travel Bucket
 * List » de Notion (lot 16, suite du 16 décembre). Les valeurs anglaises de
 * Notion deviennent des codes ; l'écran les dit en français. Fichier pur.
 */
export const BUCKET_STATUS = { want: "Envie", planning: "En préparation", done: "Vécue" } as const;
export type BucketStatus = keyof typeof BUCKET_STATUS;

export const CONTINENTS = {
  europe: "Europe",
  africa: "Afrique",
  asia: "Asie",
  oceania: "Océanie",
  "north-america": "Amérique du Nord et centrale",
  "south-america": "Amérique du Sud",
} as const;
export const TRIP_TYPES = {
  city: "Ville",
  nature: "Nature et plein air",
  beach: "Plage",
  "road-trip": "Road trip",
  wellness: "Bien-être",
  rural: "Campagne, voyage lent",
  culture: "Culture",
} as const;
export const SEASONS = { "all-year": "Toute l'année", spring: "Printemps", summer: "Été", fall: "Automne", winter: "Hiver" } as const;
export const DURATIONS = {
  weekend: "Week-end",
  "long-weekend": "Long week-end",
  "one-week": "Une semaine",
  "two-weeks": "Deux semaines",
  "three-weeks": "Trois semaines",
} as const;

export type BucketDetails = {
  status: BucketStatus;
  continents: string[];
  tripTypes: string[];
  budget: "€" | "€€" | "€€€" | null;
  seasons: string[];
  durations: string[];
  nights: number | null;
  favorite: boolean;
  booked: boolean;
  plannedTime: string | null;
};

const FROM_NOTION = {
  status: { "want to go": "want", "in planning": "planning", visited: "done" } as Record<string, BucketStatus>,
  continents: {
    europe: "europe",
    africa: "africa",
    asia: "asia",
    australia: "oceania",
    oceania: "oceania",
    "north & central america": "north-america",
    "south america": "south-america",
  } as Record<string, keyof typeof CONTINENTS>,
  tripTypes: {
    "city trip": "city",
    "nature & outdoors": "nature",
    "beach holiday": "beach",
    "road trip": "road-trip",
    wellness: "wellness",
    "rural & slow travel": "rural",
    culture: "culture",
  } as Record<string, keyof typeof TRIP_TYPES>,
  seasons: { "all year": "all-year", spring: "spring", summer: "summer", fall: "fall", autumn: "fall", winter: "winter" } as Record<
    string,
    keyof typeof SEASONS
  >,
  durations: {
    weekend: "weekend",
    "long weekend": "long-weekend",
    "one week": "one-week",
    "two weeks": "two-weeks",
    "three weeks": "three-weeks",
  } as Record<string, keyof typeof DURATIONS>,
};

const key = (value: string) => value.trim().toLowerCase();

export function bucketStatusFromNotion(value: string | null | undefined): BucketStatus | null {
  return value ? (FROM_NOTION.status[key(value)] ?? null) : null;
}

/**
 * Traduit une liste d'options Notion en codes ; une valeur inconnue est
 * ajoutée à `unknown` (signalée à l'essai), jamais inventée.
 */
export function optionsFromNotion(
  field: "continents" | "tripTypes" | "seasons" | "durations",
  values: readonly string[],
  unknown: string[],
): string[] {
  const table = FROM_NOTION[field] as Record<string, string>;
  const codes: string[] = [];
  for (const value of values) {
    const code = table[key(value)];
    if (code) {
      if (!codes.includes(code)) codes.push(code);
    } else unknown.push(`${FIELD_LABELS[field]} : ${value}`);
  }
  return codes;
}

const FIELD_LABELS = { continents: "Continent", tripTypes: "Type", seasons: "Saison", durations: "Durée" } as const;
const LABELS = { continents: CONTINENTS, tripTypes: TRIP_TYPES, seasons: SEASONS, durations: DURATIONS } as const;

/** Les étiquettes d'une destination, dans l'ordre où l'écran les montre. */
export function bucketTags(details: Pick<BucketDetails, "continents" | "tripTypes" | "budget" | "seasons" | "durations">): string[] {
  const names = (field: keyof typeof LABELS, codes: readonly string[]) =>
    codes.map((c) => (LABELS[field] as Record<string, string>)[c]).filter((v): v is string => Boolean(v));
  return [
    ...names("continents", details.continents),
    ...names("tripTypes", details.tripTypes),
    ...(details.budget ? [details.budget] : []),
    ...names("seasons", details.seasons),
    ...names("durations", details.durations),
  ];
}
