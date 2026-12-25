import { isCountryCode } from "./countries";
import { PLACE_KINDS, type PlaceKind } from "./format";
import type { AtlasCountry, MapPin, MapPinStatus } from "./map";

/**
 * Filtres de la grande carte (atlas, lot 9) : année, pays, sorte, statut, et
 * la vue (plate ou globe). Pur. Le filtre vit dans l'adresse de la page : il
 * se garde d'un rechargement à l'autre et se partage comme un lien.
 *
 * Année : un lieu ne garde que son premier et son dernier jour de visite. Il
 * répond donc à une année si l'un des deux y tombe — pas pour les années
 * entre les deux, où rien ne dit qu'Alex y était. Un lieu sans date ne répond
 * à aucune année.
 */
export const MAP_STATUSES = ["visited", "confirmed", "planned", "to_confirm", "wishlist"] as const satisfies readonly MapPinStatus[];

export type MapFilter = {
  year: number | null;
  country: string | null;
  kind: PlaceKind | null;
  /** Vide : tous les statuts. */
  statuses: MapPinStatus[];
  /** Seulement les lieux favoris d'Alex. */
  favorites: boolean;
  globe: boolean;
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export function parseMapFilter(params: Params): MapFilter {
  const year = /^\d{4}$/.test(one(params.annee)) ? Number(one(params.annee)) : null;
  const country = one(params.pays).toUpperCase();
  const kind = one(params.sorte);
  const statuses = [params.statut ?? []].flat().filter((s): s is MapPinStatus => (MAP_STATUSES as readonly string[]).includes(s));
  return {
    year: year !== null && year >= 1850 && year <= 2200 ? year : null,
    country: isCountryCode(country) ? country : null,
    kind: (PLACE_KINDS as readonly string[]).includes(kind) ? (kind as PlaceKind) : null,
    // Tous cochés revient à aucun filtre.
    statuses: new Set(statuses).size === MAP_STATUSES.length ? [] : [...new Set(statuses)],
    favorites: one(params.favoris) === "1",
    globe: one(params.vue) === "globe",
  };
}

/** Un filtre réduit-il la liste ? (La vue globe n'en est pas un.) */
export const mapFilterActive = (f: MapFilter) =>
  f.year !== null || f.country !== null || f.kind !== null || f.statuses.length > 0 || f.favorites;

const yearOf = (day: string | null) => (day ? Number(day.slice(0, 4)) : null);

export function filterPins<P extends Pick<MapPin, "countryCode" | "kind" | "status" | "firstVisitedOn" | "lastVisitedOn" | "favorite">>(
  pins: readonly P[],
  filter: MapFilter,
): P[] {
  return pins.filter(
    (p) =>
      (filter.year === null || yearOf(p.firstVisitedOn) === filter.year || yearOf(p.lastVisitedOn) === filter.year) &&
      (filter.country === null || p.countryCode === filter.country) &&
      (filter.kind === null || p.kind === filter.kind) &&
      (filter.statuses.length === 0 || filter.statuses.includes(p.status)) &&
      (!filter.favorites || p.favorite === true),
  );
}

/** Ce que les listes de choix proposent : seulement ce qui existe dans les lieux d'Alex. */
export function mapFilterChoices(pins: readonly Pick<MapPin, "countryCode" | "kind" | "status" | "firstVisitedOn" | "lastVisitedOn">[]) {
  const years = new Set<number>();
  const countries = new Set<string>();
  const kinds = new Set<PlaceKind>();
  const statuses = new Set<MapPinStatus>();
  for (const p of pins) {
    for (const y of [yearOf(p.firstVisitedOn), yearOf(p.lastVisitedOn)]) if (y !== null) years.add(y);
    if (p.countryCode) countries.add(p.countryCode);
    kinds.add(p.kind);
    statuses.add(p.status);
  }
  return {
    years: [...years].sort((a, b) => b - a),
    countries: [...countries],
    kinds: PLACE_KINDS.filter((k) => kinds.has(k)),
    statuses: MAP_STATUSES.filter((s) => statuses.has(s)),
  };
}

/** Les pays visités d'une liste de lieux (datés ou confirmés), comme `mapData().atlasCountries` mais sur une liste filtrée. */
export function countriesOfPins(pins: readonly Pick<MapPin, "countryCode" | "status" | "firstVisitedOn">[]): AtlasCountry[] {
  const found = new Map<string, AtlasCountry>();
  for (const p of pins) {
    if (!p.countryCode || (p.status !== "visited" && p.status !== "confirmed")) continue;
    const country = found.get(p.countryCode) ?? { code: p.countryCode, places: 0, firstVisitedOn: null };
    country.places++;
    const first = p.status === "visited" ? p.firstVisitedOn : null;
    if (first && (!country.firstVisitedOn || first < country.firstVisitedOn)) country.firstVisitedOn = first;
    found.set(p.countryCode, country);
  }
  return [...found.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** L'adresse de la carte pour un filtre (sans les valeurs par défaut). */
export function mapFilterQuery(filter: MapFilter): string {
  const query = new URLSearchParams();
  if (filter.year !== null) query.set("annee", String(filter.year));
  if (filter.country) query.set("pays", filter.country);
  if (filter.kind) query.set("sorte", filter.kind);
  for (const s of filter.statuses) query.append("statut", s);
  if (filter.favorites) query.set("favoris", "1");
  if (filter.globe) query.set("vue", "globe");
  const text = query.toString();
  return text ? `/voyages/carte?${text}` : "/voyages/carte";
}
