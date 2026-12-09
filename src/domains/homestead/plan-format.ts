import type { Zone } from "./format";

/**
 * Plan 3D du Homestead (lot 10, ADR 0037) : catalogue des parties, des lignes
 * et des réseaux, avec leurs valeurs par défaut. Fonctions pures, partagées par
 * le serveur et la page (aucun import de Next ni de Three.js).
 *
 * Repère : mètres, x vers l'est (largeur du terrain), y vers le sud
 * (profondeur), z vers le haut, origine au coin nord-ouest.
 */

/**
 * Les deux maisons du plan 3D (lot 12, ADR 0039) : le Homestead (le projet)
 * et « Chez moi » (le logement d'aujourd'hui, dessiné avec le même outil, sans
 * relief, réseaux ni planification).
 */
export const SITES = { homestead: "Homestead", home: "Chez moi" } as const;
export type Site = keyof typeof SITES;
export const SITE_IDS = Object.keys(SITES) as [Site, ...Site[]];

export const PART_GROUPS = {
  buildings: "Bâtiments",
  outdoor: "Pièces extérieures",
  garden: "Nourriture et végétal",
  water: "Eau",
  energy: "Énergie et déchets",
} as const;
export type PartGroup = keyof typeof PART_GROUPS;

export const ROOFS = {
  none: "Aucun",
  flat: "Plat",
  green: "Végétalisé",
  gable: "Deux pentes",
  hip: "Quatre pentes",
  pyramid: "Pyramide",
  shed: "Une pente",
} as const;
export type Roof = keyof typeof ROOFS;
export const ROOF_IDS = Object.keys(ROOFS) as [Roof, ...Roof[]];

export const MATERIALS = {
  stone: "Pierre grise",
  render: "Enduit clair",
  wood: "Bois",
  glass: "Verre",
  tile: "Terre cuite",
  soil: "Terre",
  water: "Eau",
  metal: "Métal",
  gravel: "Gravier",
  grass: "Herbe",
  solar: "Panneaux",
} as const;
export type Material = keyof typeof MATERIALS;
export const MATERIAL_IDS = Object.keys(MATERIALS) as [Material, ...Material[]];

type KindDefaults = {
  label: string;
  group: PartGroup;
  w: number;
  d: number;
  h: number;
  roof: Roof;
  material: Material;
  arches?: number;
  /** Planifiée par un espace du lot 7 (état, phase, budget, étapes) à sa création. */
  plan: boolean;
  zones: readonly Zone[];
  /** Une pièce extérieure ou un volume ouvert : pas de murs pleins. */
  open?: boolean;
};

export const PART_KINDS = {
  building: { label: "Bâtiment", group: "buildings", w: 12, d: 9, h: 3, roof: "gable", material: "render", plan: true, zones: ["maison"] },
  room: { label: "Pièce", group: "buildings", w: 5, d: 4, h: 2.8, roof: "none", material: "render", plan: true, zones: ["maison"] },
  outdoor_room: {
    label: "Pièce extérieure (cloître, cour, patio)",
    group: "outdoor",
    w: 12,
    d: 12,
    h: 2.6,
    roof: "none",
    material: "stone",
    arches: 5,
    plan: true,
    zones: ["jardin"],
    open: true,
  },
  kiosk: {
    label: "Kiosque",
    group: "outdoor",
    w: 4,
    d: 4,
    h: 2.6,
    roof: "pyramid",
    material: "wood",
    plan: true,
    zones: ["jardin"],
    open: true,
  },
  pergola: {
    label: "Pergola",
    group: "outdoor",
    w: 5,
    d: 3,
    h: 2.5,
    roof: "none",
    material: "wood",
    plan: false,
    zones: ["jardin"],
    open: true,
  },
  terrace: { label: "Terrasse", group: "outdoor", w: 6, d: 4, h: 0.2, roof: "none", material: "stone", plan: false, zones: ["jardin"] },
  path: { label: "Allée", group: "outdoor", w: 2, d: 12, h: 0.05, roof: "none", material: "gravel", plan: false, zones: ["entree"] },
  garden_bed: {
    label: "Bac de potager",
    group: "garden",
    w: 7,
    d: 1.6,
    h: 0.5,
    roof: "none",
    material: "soil",
    plan: true,
    zones: ["nourriture", "jardin"],
  },
  greenhouse: { label: "Serre", group: "garden", w: 8, d: 5, h: 2.6, roof: "gable", material: "glass", plan: true, zones: ["nourriture"] },
  orchard: {
    label: "Verger",
    group: "garden",
    w: 14,
    d: 10,
    h: 0.05,
    roof: "none",
    material: "grass",
    plan: true,
    zones: ["nourriture", "jardin"],
  },
  tree: { label: "Arbre", group: "garden", w: 3, d: 3, h: 5, roof: "none", material: "grass", plan: false, zones: ["jardin"] },
  hedge: { label: "Haie", group: "garden", w: 10, d: 1, h: 1.6, roof: "none", material: "grass", plan: false, zones: ["jardin"] },
  coop: { label: "Poulailler", group: "garden", w: 5, d: 3, h: 2.2, roof: "shed", material: "wood", plan: true, zones: ["nourriture"] },
  pool: {
    label: "Piscine naturelle",
    group: "water",
    w: 9,
    d: 6,
    h: 0.15,
    roof: "none",
    material: "water",
    plan: true,
    zones: ["eau", "spa"],
  },
  pond: { label: "Bassin", group: "water", w: 4, d: 3, h: 0.3, roof: "none", material: "water", plan: false, zones: ["eau"] },
  fountain: { label: "Fontaine", group: "water", w: 2, d: 2, h: 0.6, roof: "none", material: "stone", plan: false, zones: ["eau"] },
  well: { label: "Puits", group: "water", w: 1.6, d: 1.6, h: 1, roof: "none", material: "stone", plan: true, zones: ["eau"] },
  tank: { label: "Citerne", group: "water", w: 3, d: 3, h: 1.6, roof: "none", material: "metal", plan: true, zones: ["eau"] },
  water_treatment: {
    label: "Phyto-épuration",
    group: "water",
    w: 6,
    d: 5,
    h: 0.3,
    roof: "none",
    material: "water",
    plan: true,
    zones: ["eau", "dechets"],
  },
  solar: {
    label: "Panneaux solaires",
    group: "energy",
    w: 10,
    d: 4,
    h: 0.4,
    roof: "none",
    material: "solar",
    plan: true,
    zones: ["energie"],
  },
  battery: { label: "Batterie", group: "energy", w: 1.2, d: 0.8, h: 1.8, roof: "none", material: "metal", plan: true, zones: ["energie"] },
  compost: { label: "Compost", group: "energy", w: 3, d: 1.5, h: 1.1, roof: "none", material: "wood", plan: false, zones: ["dechets"] },
  other: { label: "Autre", group: "buildings", w: 4, d: 4, h: 2.5, roof: "flat", material: "render", plan: false, zones: [] },
  // Lot 12 : un meuble (bibliothèque, étagère, commode) posé dans une pièce ; ses étagères ont leurs propres mesures.
  furniture: { label: "Meuble", group: "buildings", w: 0.9, d: 0.32, h: 2, roof: "none", material: "wood", plan: false, zones: [] },
} as const satisfies Record<string, KindDefaults>;
export type PartKind = keyof typeof PART_KINDS;
export const PART_KIND_IDS = Object.keys(PART_KINDS) as [PartKind, ...PartKind[]];

export function kindDefaults(kind: PartKind): KindDefaults {
  return PART_KINDS[kind];
}

/**
 * Formes d'un meuble (lot 12B, ADR 0040) : ce que la 3D dessine, ses mesures
 * de départ (mètres) et sa découpe proposée. Une bibliothèque est ouverte
 * (on voit les dos) ; une commode est fermée (tiroirs, portes) ; une table,
 * un siège et un lit n'ont qu'un dessus, où l'on pose des objets.
 */
export const FURNITURE_STYLES = {
  bookcase: { label: "Bibliothèque, étagère", w: 0.9, d: 0.32, h: 2, surface: false },
  cabinet: { label: "Commode, buffet, armoire", w: 1.2, d: 0.5, h: 0.9, surface: false },
  table: { label: "Table, bureau, console", w: 1.6, d: 0.9, h: 0.75, surface: true },
  seat: { label: "Siège, canapé", w: 0.9, d: 0.85, h: 0.9, surface: true },
  bed: { label: "Lit", w: 1.6, d: 2, h: 0.5, surface: true },
  other: { label: "Autre meuble", w: 1, d: 0.5, h: 1, surface: true },
} as const;
export type FurnitureStyle = keyof typeof FURNITURE_STYLES;
export const FURNITURE_STYLE_IDS = Object.keys(FURNITURE_STYLES) as [FurnitureStyle, ...FurnitureStyle[]];

/** Ce qui peut accueillir un meuble. */
export const FURNITURE_HOSTS: readonly PartKind[] = ["room", "outdoor_room", "kiosk", "other"];

/** Sortes posées sur le plan de « Chez moi » : le logement, ses pièces et ses meubles. */
const HOME_KINDS: readonly PartKind[] = ["building", "outdoor_room", "terrace", "other"];

/**
 * Les sortes qu'on ajoute depuis le catalogue (une pièce s'ajoute depuis son
 * bâtiment, un meuble depuis sa pièce) ; « Chez moi » n'a que le logement.
 */
export function catalog(site: Site = "homestead"): { group: PartGroup; label: string; kinds: { kind: PartKind; label: string }[] }[] {
  return (Object.keys(PART_GROUPS) as PartGroup[]).map((group) => ({
    group,
    label: PART_GROUPS[group],
    kinds: PART_KIND_IDS.filter(
      (k) => PART_KINDS[k].group === group && k !== "room" && k !== "furniture" && (site === "homestead" || HOME_KINDS.includes(k)),
    ).map((kind) => ({
      kind,
      label: PART_KINDS[kind].label,
    })),
  }));
}

// ── Réseaux et lignes ─────────────────────────────────────────────────

export const NETWORKS = {
  water: { label: "Eau", unit: "L", unitLong: "litres" },
  power: { label: "Électricité", unit: "kWh", unitLong: "kWh" },
  heat: { label: "Chaleur", unit: "kWh", unitLong: "kWh de chaleur" },
  waste: { label: "Déchets", unit: "kg", unitLong: "kg" },
} as const;
export type Network = keyof typeof NETWORKS;
export const NETWORK_IDS = Object.keys(NETWORKS) as [Network, ...Network[]];

/**
 * Le réseau d'un capteur, d'après son unité : un compteur en kWh va à
 * l'électricité, un en litres ou en m³ à l'eau, un en kg aux déchets. Sert à
 * proposer le bon réseau quand on relie un appareil de Home Assistant au
 * plan (le chauffage se mesure aussi en kWh : c'est Alex qui choisit alors).
 */
export function networkForUnit(unit: string | null | undefined): Network | null {
  const u = (unit ?? "").trim().toLowerCase().replace("³", "3");
  if (["w", "kw", "mw", "wh", "kwh", "mwh", "va", "kva"].includes(u)) return "power";
  if (["l", "ml", "m3", "gal", "l/min", "l/h", "m3/h", "gal/min"].includes(u)) return "water";
  if (["kg", "g", "t"].includes(u)) return "waste";
  return null;
}

/** La vue du plan dans l'adresse (`/homestead/plan?vue=eau`) : le menu y mène directement. */
export const NETWORK_SLUGS: Record<Network, string> = { water: "eau", power: "electricite", heat: "chaleur", waste: "dechets" };

export function networkFromSlug(slug: string | null | undefined): Network | null {
  return (Object.keys(NETWORK_SLUGS) as Network[]).find((n) => NETWORK_SLUGS[n] === slug) ?? null;
}

/**
 * Sortes de lignes. Les couleurs diffèrent aussi par la clarté et le trait
 * (plein, tirets, points) : une légende écrite les accompagne toujours.
 */
export const LINE_KINDS = {
  rain: { label: "Eau de pluie", network: "water", color: "#2563EB", dash: null, width: 4 },
  potable: { label: "Eau potable", network: "water", color: "#0E7490", dash: [7, 3], width: 3 },
  grey: { label: "Eaux usées", network: "water", color: "#B45309", dash: [2, 3], width: 3 },
  treated: { label: "Eau épurée", network: "water", color: "#059669", dash: null, width: 4 },
  rigole: { label: "Rigole", network: "water", color: "#5B9BEA", dash: null, width: 3 },
  irrigation: { label: "Arrosage", network: "water", color: "#10B981", dash: [5, 3], width: 2 },
  production: { label: "Production solaire", network: "power", color: "#D97706", dash: null, width: 5 },
  distribution: { label: "Distribution", network: "power", color: "#1D4ED8", dash: null, width: 3 },
  grid: { label: "Réseau public", network: "power", color: "#475569", dash: [6, 3], width: 3 },
  heating: { label: "Chauffage", network: "heat", color: "#DC2626", dash: null, width: 4 },
  hot_water: { label: "Eau chaude", network: "heat", color: "#EA580C", dash: [6, 3], width: 3 },
  organic: { label: "Déchets organiques", network: "waste", color: "#92400E", dash: [3, 3], width: 3 },
  compost: { label: "Compost vers le potager", network: "waste", color: "#4D7C0F", dash: null, width: 4 },
} as const satisfies Record<string, { label: string; network: Network; color: string; dash: readonly number[] | null; width: number }>;
export type LineKind = keyof typeof LINE_KINDS;
export const LINE_KIND_IDS = Object.keys(LINE_KINDS) as [LineKind, ...LineKind[]];

export function lineKindsOf(network: Network): LineKind[] {
  return LINE_KIND_IDS.filter((k) => LINE_KINDS[k].network === network);
}

export const FLOW_DIRECTIONS = { consume: "Consomme", produce: "Produit", store: "Stocke" } as const;
export type FlowDirection = keyof typeof FLOW_DIRECTIONS;
export const FLOW_DIRECTION_IDS = Object.keys(FLOW_DIRECTIONS) as [FlowDirection, ...FlowDirection[]];

// ── Chauffage ─────────────────────────────────────────────────────────

/** Options de chauffage à comparer, avec un rendement et un prix de l'énergie par défaut (c€/kWh). */
export const HEAT_KINDS = {
  heat_pump: { label: "Pompe à chaleur air-eau", efficiency: 3.5, priceCents: 30 },
  geothermal: { label: "Géothermie", efficiency: 4.5, priceCents: 30 },
  wood_stove: { label: "Poêle à bois", efficiency: 0.8, priceCents: 7 },
  pellet_stove: { label: "Poêle à pellets", efficiency: 0.9, priceCents: 9 },
  solar_thermal: { label: "Solaire thermique (avec appoint électrique)", efficiency: 1, priceCents: 30 },
  electric: { label: "Radiateurs électriques", efficiency: 1, priceCents: 30 },
  other: { label: "Autre", efficiency: 1, priceCents: 0 },
} as const;
export type HeatKind = keyof typeof HEAT_KINDS;
export const HEAT_KIND_IDS = Object.keys(HEAT_KINDS) as [HeatKind, ...HeatKind[]];

// ── Fenêtres flottantes ───────────────────────────────────────────────

export const PANES = {
  overview: "Aperçu",
  energy: "Énergie",
  care: "Entretien et automatisations",
  actions: "Actions",
  todo: "À faire",
  budget: "Budget",
  plants: "Plantes",
  water: "Eau",
  finds: "Équipements et idées",
  storage: "Rangement",
} as const;
export type Pane = keyof typeof PANES;
export const PANE_IDS = Object.keys(PANES) as [Pane, ...Pane[]];

/** Fenêtres qui s'ouvrent pour une partie (toutes, sauf celles qui n'ont rien à dire). */
export function panesFor(kind: PartKind, planned: boolean, site: Site = "homestead"): Pane[] {
  // Un meuble montre ce qu'il range ; « Chez moi » n'a ni réseaux ni budget.
  if (kind === "furniture") return ["overview", "storage"];
  if (site === "home") return FURNITURE_HOSTS.includes(kind) ? ["overview", "storage", "actions"] : ["overview", "actions"];
  const panes: Pane[] = ["overview", "energy", "care", "actions"];
  if (FURNITURE_HOSTS.includes(kind)) panes.push("storage");
  // Les trouvailles (lot 11) se rangent par espace : une partie sans espace n'en a pas.
  if (planned) panes.push("todo", "budget", "finds");
  if (kind === "garden_bed" || kind === "greenhouse" || kind === "orchard") panes.push("plants");
  if (PART_KINDS[kind].group === "water" || kind === "garden_bed") panes.push("water");
  return panes;
}

/**
 * Position par défaut d'une fenêtre : en colonne de part et d'autre de la vue,
 * sous le bandeau du haut ; les rangées se partagent la hauteur de la vue
 * (`paneHeight`), pour que les fenêtres ne se cachent pas l'une l'autre.
 */
export function defaultPanePosition(index: number, viewWidth: number, viewHeight = 720, count = 8): { x: number; y: number } {
  const column = index % 2;
  const row = Math.floor(index / 2);
  return { x: column === 0 ? 16 : Math.max(340, viewWidth - 336), y: 60 + row * paneHeight(viewHeight, count) };
}

/** Bandeau du haut (60 px) et réglages du soleil et des niveaux en bas de la vue (70 px), laissés libres. */
const PANES_RESERVED = 130;

/** Hauteur d'une rangée de fenêtres (la fenêtre fait 8 px de moins, son contenu défile). */
export function paneHeight(viewHeight: number, count: number): number {
  return Math.max(120, Math.floor((viewHeight - PANES_RESERVED) / Math.max(1, Math.ceil(count / 2))));
}

// ── Niveaux ───────────────────────────────────────────────────────────

/** Nom proposé pour un niveau : rez-de-chaussée, étage, 2ᵉ étage, sous-sol… */
export function levelName(level: number): string {
  if (level === 0) return "Rez-de-chaussée";
  if (level === 1) return "Étage";
  if (level > 1) return `${level}ᵉ étage`;
  if (level === -1) return "Sous-sol";
  return `${-level}ᵉ sous-sol`;
}

/** Étapes types d'une partie planifiée (modèle de fiche de la Maison future de Notion). */
export const STANDARD_STEPS = [
  "Recherche et inspirations",
  "Plan et dimensions",
  "Liste de matériel et devis",
  "Urbanisme et permis",
  "Réalisation",
  "Finitions et mise en service",
] as const;

/** Libellé d'une quantité dans l'unité du réseau (« 4,1 kWh », « 320 L »). */
export function amountLabel(network: Network, value: number): string {
  const digits = network === "water" ? 0 : value < 10 ? 1 : 0;
  return `${value.toLocaleString("fr-BE", { maximumFractionDigits: digits, minimumFractionDigits: 0 })} ${NETWORKS[network].unit}`;
}
