/**
 * Homestead (lot 7, ADR 0033) : libellés, correspondance avec les valeurs de
 * Notion, calendrier potager et note d'une annonce de terrain. Fonctions pures.
 */
export const ZONES = {
  eau: { label: "Eau", system: true },
  energie: { label: "Énergie", system: true },
  nourriture: { label: "Nourriture", system: true },
  dechets: { label: "Déchets", system: true },
  jardin: { label: "Jardin", system: false },
  maison: { label: "Maison principale", system: false },
  annexe: { label: "Annexe", system: false },
  atelier: { label: "Atelier", system: false },
  bibliotheque: { label: "Bibliothèque", system: false },
  cinema: { label: "Cinéma", system: false },
  spa: { label: "Spa", system: false },
  sport: { label: "Sport", system: false },
  entree: { label: "Entrée", system: false },
  guest_house: { label: "Guest house", system: false },
} as const;
export type Zone = keyof typeof ZONES;
export const ZONE_IDS = Object.keys(ZONES) as [Zone, ...Zone[]];
/** Les quatre systèmes d'autonomie du plan directeur. */
export const SYSTEMS = ZONE_IDS.filter((z) => ZONES[z].system);

export const SPACE_STATUSES = {
  idea: "Idée",
  planning: "Planification",
  funding: "Financement",
  works: "En travaux",
  done: "Fait",
} as const;
export type SpaceStatus = keyof typeof SPACE_STATUSES;
export const SPACE_STATUS_IDS = Object.keys(SPACE_STATUSES) as [SpaceStatus, ...SpaceStatus[]];

export const PRIORITIES = { low: "Faible", medium: "Moyenne", high: "Haute", extreme: "Extrême" } as const;
export type Priority = keyof typeof PRIORITIES;
export const PRIORITY_IDS = Object.keys(PRIORITIES) as [Priority, ...Priority[]];

export const ELEMENT_STATUSES = { idea: "À étudier", chosen: "Choisi", bought: "Acheté", installed: "Installé" } as const;
export type ElementStatus = keyof typeof ELEMENT_STATUSES;
export const ELEMENT_STATUS_IDS = Object.keys(ELEMENT_STATUSES) as [ElementStatus, ...ElementStatus[]];

export const PLANT_STATUSES = {
  idea: "Idée",
  to_buy: "À acheter",
  planted: "Planté",
  established: "Établi",
  abandoned: "Abandonné",
} as const;
export type PlantStatus = keyof typeof PLANT_STATUSES;
export const PLANT_STATUS_IDS = Object.keys(PLANT_STATUSES) as [PlantStatus, ...PlantStatus[]];

export const CYCLES = { annual: "Annuelle", biennial: "Bisannuelle", perennial: "Vivace", tree: "Arbre" } as const;
export const DIFFICULTIES = { easy: "Facile", medium: "Moyen", hard: "Exigeant" } as const;
export const EXPOSURES = { sun: "Plein soleil", half_shade: "Mi-ombre", shade: "Ombre" } as const;
export const SOILS = { rich: "Riche", poor: "Pauvre", moist: "Humide", dry: "Sec", chalky: "Calcaire", acid: "Acide" } as const;
export const HARDINESS = {
  drought: "Sécheresse",
  heat: "Canicule",
  frost: "Gel",
  waterlogging: "Excès d'eau",
  disease: "Maladies",
} as const;
export const TOXICITY = { humans: "Humains", chickens: "Poules", dogs: "Chiens", cats: "Chats" } as const;
export const USES = {
  edible: "Comestible",
  melliferous: "Mellifère",
  hedge: "Haie, brise-vent",
  shade: "Ombre",
  decor: "Déco",
  medicinal: "Médicinal",
  soil: "Sol (azote, paillage)",
  repellent: "Répulsif",
} as const;

export const LISTING_STATUSES = { new: "Nouvelle", to_visit: "À visiter", favorite: "Favorite", rejected: "Écartée" } as const;

/** Ce à quoi un lieu résiste (choix d'Alex, repris de la base Notion « Recherche d'endroit », lot 11). */
export const RESILIENCE = {
  flood: "Inondation",
  mudslide: "Coulées de boue",
  drought: "Sécheresse",
  heatwave: "Canicule",
  wildfire: "Feux de forêt",
  storm: "Tempêtes",
  clay: "Argiles",
  landslide: "Glissement de terrain",
  sea_rise: "Montée des eaux",
  hail: "Grêle",
} as const;
export type Resilience = keyof typeof RESILIENCE;
export const RESILIENCE_IDS = Object.keys(RESILIENCE) as [Resilience, ...Resilience[]];

/** Où est le lieu : isolé, hameau, village, ville (ce n'est pas la note d'isolement de 1 à 5). */
export const SETTLEMENTS = { isolated: "Isolé", hamlet: "Hameau", village: "Village", town: "Ville" } as const;
export type Settlement = keyof typeof SETTLEMENTS;
export const SETTLEMENT_IDS = Object.keys(SETTLEMENTS) as [Settlement, ...Settlement[]];
export type ListingStatus = keyof typeof LISTING_STATUSES;
export const LISTING_STATUS_IDS = Object.keys(LISTING_STATUSES) as [ListingStatus, ...ListingStatus[]];

export const MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

export function label<T extends Record<string, string>>(labels: T, key: string | null | undefined): string {
  return key && Object.hasOwn(labels, key) ? labels[key as keyof T]! : "—";
}

// ── Valeurs de Notion → codes de SYLAS (import) ─────────────────────────

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Code dont le libellé (ou un synonyme) correspond à une valeur de Notion, ou null. */
export function codeFor(labels: Record<string, string>, value: string, synonyms: Record<string, string> = {}): string | null {
  const wanted = fold(value);
  if (!wanted) return null;
  for (const [code, text] of Object.entries(labels)) if (fold(text) === wanted || code === wanted) return code;
  return synonyms[wanted] ?? null;
}

export const NOTION_SYNONYMS = {
  zones: { "maison principale": "maison", dechet: "dechets", "guest house": "guest_house" },
  status: { plannification: "planning" },
  priority: { extreme: "extreme" },
  toxicity: { chat: "cats" },
  uses: { "mellifere abeilles": "melliferous", "haie brise vent": "hedge", "sol azote paillage": "soil" },
} as const;

/** Mois (1 à 12) depuis des noms de mois en français (« Mars », « août »). */
export function monthNumbers(names: string[]): number[] {
  const folded = MONTHS.map(fold);
  return [...new Set(names.map((n) => folded.indexOf(fold(n)) + 1).filter((m) => m > 0))].sort((a, b) => a - b);
}

/** « mars, avril, mai » — ou « de mars à mai » pour une suite de mois. */
export function monthsLabel(months: number[]): string {
  const sorted = [...new Set(months)].filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
  if (!sorted.length) return "—";
  const consecutive = sorted.length >= 3 && sorted.every((m, i) => i === 0 || m === sorted[i - 1]! + 1);
  if (consecutive) return `de ${MONTHS[sorted[0]! - 1]} à ${MONTHS[sorted[sorted.length - 1]! - 1]}`;
  return sorted.map((m) => MONTHS[m - 1]).join(", ");
}

// ── Calendrier potager ───────────────────────────────────────────────────

export type GardenAction = "sow" | "plant" | "harvest";
export const GARDEN_ACTIONS: Record<GardenAction, { verb: string; title: (month: string) => string }> = {
  sow: { verb: "Semer", title: (m) => `Semis de ${m}` },
  plant: { verb: "Planter", title: (m) => `Plantations de ${m}` },
  harvest: { verb: "Récolter", title: (m) => `Récoltes de ${m}` },
};

/** Les plantes ACTIVES (ni idée, ni abandonnée… sauf à semer/acheter) concernées par un geste ce mois-là. */
export function gardenWork<
  T extends { name: string; status: PlantStatus; sowMonths: number[]; plantMonths: number[]; harvestMonths: number[] },
>(plants: T[], month: number): Record<GardenAction, T[]> {
  const active = plants.filter((p) => p.status !== "abandoned" && p.status !== "idea");
  return {
    // On sème ou plante ce qu'on a ou va acheter ; on récolte ce qui est en terre.
    sow: active.filter((p) => p.sowMonths.includes(month) && p.status !== "established"),
    plant: active.filter((p) => p.plantMonths.includes(month) && (p.status === "to_buy" || p.status === "planted")),
    harvest: active.filter((p) => p.harvestMonths.includes(month) && (p.status === "planted" || p.status === "established")),
  };
}

// ── Note d'une annonce de terrain ────────────────────────────────────────

export type ListingScoreInput = {
  priceCents: number | null;
  surfaceM2: number | null;
  isolation: number | null;
  access: number | null;
  climate: number | null;
};
export type Criteria = { maxPriceCents: number | null; minSurfaceM2: number | null };

/**
 * Note sur 100 : prix et surface (comparés aux critères), puis isolement,
 * accès et risques climatiques (notés de 1 à 5 par Alex ; 5 = très bien,
 * pour le climat : peu de risques). Une composante inconnue ne compte pas :
 * la note dit sur combien de critères elle porte (`known`).
 */
export function listingScore(
  listing: ListingScoreInput,
  criteria: Criteria,
): { score: number | null; known: number; parts: Record<string, number | null> } {
  const parts: Record<string, number | null> = { price: null, surface: null, isolation: null, access: null, climate: null };
  if (listing.priceCents !== null && criteria.maxPriceCents) {
    const ratio = listing.priceCents / criteria.maxPriceCents;
    // Au prix maximum : 50 ; à moitié prix ou moins : 100 ; au-delà de +50 % : 0.
    parts.price = ratio <= 0.5 ? 100 : ratio <= 1 ? Math.round(50 + (1 - ratio) * 100) : ratio >= 1.5 ? 0 : Math.round((1.5 - ratio) * 100);
  }
  if (listing.surfaceM2 !== null && criteria.minSurfaceM2) {
    const ratio = listing.surfaceM2 / criteria.minSurfaceM2;
    parts.surface = ratio >= 2 ? 100 : ratio >= 1 ? Math.round(50 + (ratio - 1) * 50) : Math.round(Math.max(0, ratio) * 50);
  }
  for (const key of ["isolation", "access", "climate"] as const) {
    const value = listing[key];
    if (value !== null) parts[key] = (value - 1) * 25;
  }
  const values = Object.values(parts).filter((v): v is number => v !== null);
  return { score: values.length ? Math.round(values.reduce((s, v) => s + v, 0) / values.length) : null, known: values.length, parts };
}

/** Surface lisible : « 8 500 m² » ou « 2,3 ha ». */
export function surfaceLabel(m2: number | null): string {
  if (m2 === null) return "—";
  if (m2 >= 10_000) return `${(m2 / 10_000).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} ha`;
  return `${m2.toLocaleString("fr-BE")} m²`;
}
