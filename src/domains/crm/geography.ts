import type { Queryable } from "../../lib/db";
import { countryCodeFromName, countryName } from "../travel/countries";
import { matchName } from "./format";
import type { PostalAddress } from "./vcard";

/**
 * Communication V7, étape 09A (C9) : la géographie du carnet, à partir des seules adresses ACTUELLES des fiches.
 *
 * - Aucun géocodage externe : rien du carnet ne part chez un fournisseur de cartes. Une ville se place sur la carte
 *   seulement si SYLAS la connaît déjà avec des coordonnées (un lieu de Voyages), et à la précision de la ville.
 * - Un domicile n'est jamais placé à l'adresse d'une entreprise ; aucune rencontre, position d'un proche ni
 *   localisation en direct ; aucun quartier inventé à partir d'un code postal.
 * - Le lien « Ouvrir dans Google Maps » ne porte que le texte de l'adresse, jamais le nom, les étiquettes ou les
 *   notes, et il n'est suivi que si Alex clique.
 */

export type AddressKind = "perso" | "travail" | "autre";
export const ADDRESS_KIND_LABEL: Record<AddressKind, string> = { perso: "Personnelle", travail: "Professionnelle", autre: "Autre" };

/** Le libellé de la fiche dit de quelle adresse il s'agit ; un libellé libre (« Club ») reste « autre ». */
export function addressKind(label: string | null): AddressKind {
  const key = matchName(label ?? "");
  if (["perso", "domicile", "home", "maison", "personnelle"].includes(key)) return "perso";
  if (["travail", "work", "bureau", "pro", "professionnelle"].includes(key)) return "travail";
  return "autre";
}

/** « Rue de l'Exemple 1, 1000 Bruxelles, Belgique » : ce qui est connu, dans l'ordre d'une enveloppe. */
export function formatAddress(a: PostalAddress): string {
  const town = [a.postalCode, a.city].filter(Boolean).join(" ");
  return [a.street, town, a.region, a.country ?? (a.countryCode ? countryName(a.countryCode) : null)].filter(Boolean).join(", ");
}

/** Le code pays de l'adresse : celui d'Apple s'il est là, sinon le nom écrit, sinon rien (jamais deviné). */
export function addressCountry(a: PostalAddress): string | null {
  return a.countryCode ?? countryCodeFromName(a.country);
}

/** Lien de recherche Google Maps : le texte de l'adresse seulement. */
export function mapsUrl(a: PostalAddress): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formatAddress(a))}`;
}

export type Coordinates = { latitude: number; longitude: number };
type KnownCity = Coordinates & { name: string };
const cityKey = (city: string, country: string | null) => `${matchName(city)}|${country ?? ""}`;

/**
 * Les villes que SYLAS connaît déjà avec des coordonnées (lieux de Voyages de type ville). C'est la seule source de
 * position : une ville absente reste dans la liste, sans point sur la carte.
 */
export async function knownCities(db: Queryable): Promise<Map<string, KnownCity>> {
  const rows = await db.query<{ city: string; country_code: string | null; latitude: number; longitude: number }>(
    `SELECT coalesce(p.city, i.title) AS city, p.country_code, p.latitude, p.longitude
       FROM places p JOIN items i ON i.id = p.item_id
      WHERE p.latitude IS NOT NULL AND p.kind = 'city' AND i.archived_at IS NULL`,
  );
  const map = new Map<string, KnownCity>();
  for (const r of rows.rows) {
    const key = cityKey(r.city, r.country_code);
    if (!map.has(key)) map.set(key, { name: r.city, latitude: r.latitude, longitude: r.longitude });
    // Sans pays connu côté lieu : la ville seule ne suffit que si elle est unique.
    const bare = cityKey(r.city, null);
    if (!map.has(bare)) map.set(bare, { name: r.city, latitude: r.latitude, longitude: r.longitude });
  }
  return map;
}

function locate(a: PostalAddress, cities: Map<string, KnownCity>): Coordinates | null {
  if (!a.city) return null;
  const country = addressCountry(a);
  const found = (country ? cities.get(cityKey(a.city, country)) : undefined) ?? (country ? undefined : cities.get(cityKey(a.city, null)));
  return found ? { latitude: found.latitude, longitude: found.longitude } : null;
}

// ── Une personne ─────────────────────────────────────────────────────────────────────────────

export type AddressRow = {
  index: number;
  kind: AddressKind;
  label: string;
  text: string;
  city: string | null;
  countryCode: string | null;
  mapsUrl: string;
  /** Position à la précision de la ville, si SYLAS la connaît ; sinon null (liste et liens seulement). */
  position: Coordinates | null;
};

export function addressRows(addresses: readonly PostalAddress[], cities: Map<string, KnownCity>): AddressRow[] {
  return addresses.map((a, index) => {
    const kind = addressKind(a.label);
    return {
      index,
      kind,
      label: kind === "autre" && a.label ? a.label : ADDRESS_KIND_LABEL[kind],
      text: formatAddress(a),
      city: a.city,
      countryCode: addressCountry(a),
      mapsUrl: mapsUrl(a),
      position: locate(a, cities),
    };
  });
}

// ── Carte générale ───────────────────────────────────────────────────────────────────────────

export type MapFilter = "tout" | "perso" | "travail";

export type CityGroup = {
  key: string;
  name: string;
  people: { id: string; name: string; kinds: AddressKind[] }[];
  position: Coordinates | null;
  /** La ville et son pays dans Google Maps : jamais une rue, jamais un nom. Null sans ville. */
  mapsUrl: string | null;
};

export type CountryGroup = { code: string | null; name: string; count: number; cities: CityGroup[] };

export type ContactsMap = {
  countries: CountryGroup[];
  /** Personnes dont aucune adresse ne dit ni ville ni pays : listées à part, jamais placées. */
  unplaced: { id: string; name: string; text: string }[];
  /** Personnes distinctes ayant au moins une adresse retenue par le filtre. */
  total: number;
};

/**
 * Le carnet regroupé par pays puis par ville. Une personne n'est comptée qu'une fois par secteur, même avec deux
 * adresses dans la même ville ; « autre » n'entre que dans « tout ».
 */
export async function contactsMap(db: Queryable, filter: MapFilter = "tout"): Promise<ContactsMap> {
  const [rows, cities] = await Promise.all([
    db.query<{ item_id: string; title: string; addresses: PostalAddress[] }>(
      `SELECT p.item_id, i.title, p.addresses FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete' AND p.addresses <> '[]'::jsonb`,
    ),
    knownCities(db),
  ]);
  const countries = new Map<string, { code: string | null; name: string; people: Set<string>; cities: Map<string, CityGroup> }>();
  const unplaced: ContactsMap["unplaced"] = [];
  const everyone = new Set<string>();
  for (const r of rows.rows) {
    const kept = r.addresses.filter((a) => filter === "tout" || addressKind(a.label) === filter);
    if (!kept.length) continue;
    everyone.add(r.item_id);
    let placed = false;
    for (const a of kept) {
      const code = addressCountry(a);
      if (!a.city && !code) continue;
      placed = true;
      const countryKey = code ?? "?";
      const country = countries.get(countryKey) ?? {
        code,
        name: code ? countryName(code) : "Pays non précisé",
        people: new Set<string>(),
        cities: new Map<string, CityGroup>(),
      };
      countries.set(countryKey, country);
      country.people.add(r.item_id);
      const key = a.city ? matchName(a.city) : "";
      const city = country.cities.get(key) ?? {
        key: `${countryKey}|${key}`,
        name: a.city ?? "Ville non précisée",
        people: [],
        position: locate(a, cities),
        mapsUrl: a.city
          ? mapsUrl({
              label: null,
              street: null,
              postalCode: null,
              city: a.city,
              region: null,
              country: code ? countryName(code) : null,
              countryCode: code,
            })
          : null,
      };
      country.cities.set(key, city);
      const kind = addressKind(a.label);
      const existing = city.people.find((p) => p.id === r.item_id);
      if (existing) {
        if (!existing.kinds.includes(kind)) existing.kinds.push(kind);
      } else city.people.push({ id: r.item_id, name: r.title, kinds: [kind] });
    }
    if (!placed) unplaced.push({ id: r.item_id, name: r.title, text: kept.map(formatAddress).join(" · ") });
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "fr");
  return {
    countries: [...countries.values()]
      .map((c) => ({
        code: c.code,
        name: c.name,
        count: c.people.size,
        cities: [...c.cities.values()].map((city) => ({ ...city, people: city.people.sort(byName) })).sort(byName),
      }))
      .sort((a, b) => b.count - a.count || byName(a, b)),
    unplaced: unplaced.sort(byName),
    total: everyone.size,
  };
}

/** Une ville de la carte, retrouvée par sa clé (« BE|bruxelles ») : sert à « Voir leurs liens ». */
export function cityOf(map: ContactsMap, key: string): (CityGroup & { country: string }) | null {
  for (const country of map.countries) {
    const city = country.cities.find((c) => c.key === key);
    if (city) return { ...city, country: country.name };
  }
  return null;
}

/** Les villes où Alex connaît le plus de monde, la plus peuplée d'abord. */
export function topCities(map: ContactsMap, limit = 8): (CityGroup & { country: string })[] {
  return map.countries
    .flatMap((country) => country.cities.filter((c) => c.key.split("|")[1]).map((c) => ({ ...c, country: country.name })))
    .sort((a, b) => b.people.length - a.people.length || a.name.localeCompare(b.name, "fr"))
    .slice(0, limit);
}

// ── Voyages ──────────────────────────────────────────────────────────────────────────────────

export type DestinationContact = { id: string; name: string; city: string | null; reason: string; strength: "ville" | "pays" };

/**
 * Les contacts dont une adresse ACTUELLE correspond à une destination : même ville (et même pays s'il est connu),
 * sinon même pays. Rien n'est supposé de leur présence aux dates du séjour, et rien n'est partagé avec les autres
 * voyageurs.
 */
export async function contactsForDestinations(
  db: Queryable,
  destinations: readonly { city: string | null; countryCode: string | null }[],
): Promise<DestinationContact[]> {
  const wanted = destinations.filter((d) => d.city || d.countryCode);
  if (!wanted.length) return [];
  const rows = await db.query<{ item_id: string; title: string; addresses: PostalAddress[] }>(
    `SELECT p.item_id, i.title, p.addresses FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete' AND p.addresses <> '[]'::jsonb`,
  );
  const out: DestinationContact[] = [];
  for (const r of rows.rows) {
    let best: DestinationContact | null = null;
    for (const a of r.addresses) {
      const country = addressCountry(a);
      const kind = ADDRESS_KIND_LABEL[addressKind(a.label)].toLowerCase();
      for (const d of wanted) {
        const sameCountry = Boolean(d.countryCode && country && d.countryCode === country);
        const countryCompatible = !d.countryCode || !country || d.countryCode === country;
        if (d.city && a.city && matchName(d.city) === matchName(a.city) && countryCompatible) {
          best = {
            id: r.item_id,
            name: r.title,
            city: a.city,
            reason: `Adresse ${kind} à ${a.city}${country ? ` (${countryName(country)})` : ""}`,
            strength: "ville",
          };
          break;
        }
        if (!best && sameCountry)
          best = {
            id: r.item_id,
            name: r.title,
            city: a.city,
            reason: a.city
              ? `Adresse ${kind} à ${a.city} (${countryName(country)}) : même pays, autre ville`
              : `Adresse ${kind} dans le même pays (${countryName(country)})`,
            strength: "pays",
          };
      }
      if (best?.strength === "ville") break;
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => (a.strength === b.strength ? a.name.localeCompare(b.name, "fr") : a.strength === "ville" ? -1 : 1));
}
