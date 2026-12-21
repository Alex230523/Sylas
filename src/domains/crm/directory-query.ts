import {
  CHANNELS,
  DIRECTORY_SORTS,
  MISSING_FIELDS,
  type Channel,
  type DirectoryInput,
  type DirectorySort,
  type MissingField,
} from "./directory";
import type { ExportInput } from "./export";

/**
 * L'état de l'annuaire dans l'adresse (C3 : « conserver filtres, tri, position et requête au retour ») : des
 * paramètres en français, lisibles et partageables entre la grille, la fiche (liste des voisins) et l'export.
 * Rien de privé n'y figure : des identifiants internes et des critères, jamais un nom ni une adresse.
 */
export type DirectoryParams = Record<string, string | string[] | undefined>;

export const PRESET_VIEWS = {
  tous: { label: "Tous", filter: {} },
  favoris: { label: "Favoris", filter: { favorites: true } },
  importants: { label: "Importants", filter: { important: true } },
  "a-relancer": { label: "Relations à entretenir", filter: { dueForContact: true } },
  anniversaires: { label: "Anniversaires (30 j)", filter: { birthdayWithinDays: 30, sort: "birthday" } },
  "sans-nouvelles": { label: "Sans nouvelles (90 j)", filter: { noNewsSinceDays: 90, important: true } },
} as const satisfies Record<string, { label: string; filter: DirectoryInput }>;
export type PresetView = keyof typeof PRESET_VIEWS;

/** Les clés que l'annuaire comprend ; tout le reste de l'adresse est ignoré. */
export const DIRECTORY_KEYS = [
  "vue",
  "q",
  "etiquette",
  "projets",
  "organisations",
  "canaux",
  "manquants",
  "liste",
  "tri",
  "affichage",
] as const;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const many = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v.join(",") : (v ?? ""))
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 50);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function presetOf(params: DirectoryParams): PresetView {
  const v = one(params.vue);
  return v && v in PRESET_VIEWS ? (v as PresetView) : "tous";
}

/** Adresse → filtres de l'annuaire ; une valeur inconnue est écartée plutôt que de faire échouer la page. */
export type DirectoryFilter = Omit<DirectoryInput, "projects" | "organizations" | "channels" | "missing"> & {
  projects: string[];
  organizations: string[];
  channels: Channel[];
  missing: MissingField[];
};

export function directoryFilter(params: DirectoryParams): DirectoryFilter {
  const preset = PRESET_VIEWS[presetOf(params)].filter as DirectoryInput;
  const sort = one(params.tri);
  const list = one(params.liste);
  return {
    ...preset,
    q: one(params.q)?.slice(0, 100),
    tag: one(params.etiquette)?.slice(0, 40),
    projects: many(params.projets).filter((x) => /^[a-z0-9-]{1,60}$/.test(x)),
    organizations: many(params.organisations).filter((x) => uuid.test(x)),
    channels: many(params.canaux).filter((x): x is Channel => (CHANNELS as readonly string[]).includes(x)),
    missing: many(params.manquants).filter((x): x is MissingField => (MISSING_FIELDS as readonly string[]).includes(x)),
    listId: list && uuid.test(list) ? list : undefined,
    sort:
      sort && (DIRECTORY_SORTS as readonly string[]).includes(sort) ? (sort as DirectorySort) : (preset.sort as DirectorySort | undefined),
  };
}

/** Les seuls paramètres de l'annuaire, pour reconstruire une adresse (retour, voisins, export). */
export function directorySearch(params: DirectoryParams, patch: Record<string, string | undefined> = {}): URLSearchParams {
  const next = new URLSearchParams();
  for (const key of DIRECTORY_KEYS) {
    const value = key in patch ? patch[key] : Array.isArray(params[key]) ? (params[key] as string[]).join(",") : params[key];
    if (value && !(key === "vue" && value === "tous")) next.set(key, value as string);
  }
  return next;
}

export function exportQuery(search: URLSearchParams): ExportInput {
  const params: DirectoryParams = Object.fromEntries(search.entries());
  const scope = search.get("portee");
  const ids = many(search.get("ids") ?? undefined).filter((x) => uuid.test(x));
  return {
    ...directoryFilter(params),
    ids: scope === "selection" ? ids : undefined,
    format: (search.get("format") ?? "csv") as ExportInput["format"],
    scope: scope === "selection" ? "selection" : scope === "tout" ? "all" : "filtered",
  };
}
