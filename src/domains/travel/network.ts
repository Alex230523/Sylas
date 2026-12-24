import type { Queryable } from "../../lib/db";
import { isModuleEnabled } from "../../lib/modules/settings";
import { localDate } from "../../lib/time";
import { ADDRESS_KIND_LABEL, contactsMap } from "../crm/geography";
import { myNetwork } from "../crm/network";
import { countryCodeFromName, countryName } from "./countries";
import { normName } from "./pin-traveler";

/**
 * Réseau international (atlas, fonction D) : qui Alex connaît dans une
 * destination, où ils se sont rencontrés, quels voyages ils ont partagés.
 *
 * Trois liens géographiques, jamais confondus :
 *  - résidence : une adresse ACTUELLE du carnet (ville ou pays), non datée ;
 *  - rencontre : le lieu écrit par Alex dans une rencontre, situé seulement
 *    s'il porte le nom d'un lieu connu de Voyages ou d'un pays ;
 *  - voyage commun : un accompagnant noté par Alex sur un voyage ou une étape.
 * Une personne rencontrée à un endroit peut habiter ailleurs : les deux liens
 * restent distincts. Rien n'est géocodé à l'extérieur, rien n'est déduit.
 *
 * Tout vient du module Contacts : s'il est éteint, la fonction ne lit rien du
 * carnet et rend un réseau vide (`enabled: false`).
 */
export type LinkKind = "residence" | "encounter" | "trip";
export const LINK_KIND_LABELS: Record<LinkKind, string> = { residence: "y habite", encounter: "rencontré là", trip: "voyage commun" };

export type NetworkLink = {
  kind: LinkKind;
  personId: string;
  name: string;
  countryCode: string | null;
  /** `null` : connu au niveau du pays seulement. */
  city: string | null;
  /** Jour du fait (rencontre, étape) ; `null` pour une adresse actuelle, qui n'est pas datée. */
  date: string | null;
  approximate: boolean;
  detail: string;
  tripId: string | null;
};

export type TravelNetwork = {
  enabled: boolean;
  links: NetworkLink[];
  /** Cercles et projets de chaque personne (une personne peut en avoir plusieurs). */
  groupsOf: Record<string, string[]>;
  groups: { key: string; label: string }[];
  /** Rencontres dont le lieu écrit ne correspond à aucun lieu connu : comptées, jamais placées. */
  unplacedEncounters: number;
  trips: { id: string; title: string; startsOn: string | null; companions: string[] }[];
};

export const EMPTY_NETWORK: TravelNetwork = { enabled: false, links: [], groupsOf: {}, groups: [], unplacedEncounters: 0, trips: [] };

type Located = { countryCode: string | null; city: string | null };

/** « Tunis », « Tunis, Tunisie », « Tunisie » → ville connue de Voyages et pays ; sinon rien. Pur. */
export function locateText(
  text: string,
  places: readonly { name: string; city: string | null; countryCode: string | null }[],
): Located | null {
  const parts = text
    .split(/[,;(]/)
    .map((p) => p.replace(/\)/g, "").trim())
    .filter(Boolean);
  const country = parts.length > 1 ? countryCodeFromName(parts[parts.length - 1]) : countryCodeFromName(text.trim());
  for (const part of parts) {
    const name = normName(part);
    if (!name) continue;
    const found = places.filter(
      (p) => (normName(p.name) === name || (p.city && normName(p.city) === name)) && (!country || p.countryCode === country),
    );
    const countries = new Set(found.map((p) => p.countryCode));
    // Deux villes du même nom dans deux pays : on ne choisit pas à la place d'Alex.
    if (found.length && countries.size === 1) return { countryCode: found[0]!.countryCode, city: found[0]!.city ?? found[0]!.name };
  }
  return country ? { countryCode: country, city: null } : null;
}

export async function travelNetwork(db: Queryable, today = localDate()): Promise<TravelNetwork> {
  if (!(await isModuleEnabled(db, "crm"))) return EMPTY_NETWORK;
  const links: NetworkLink[] = [];

  const residence = await contactsMap(db, "tout");
  for (const country of residence.countries) {
    for (const city of country.cities) {
      for (const person of city.people) {
        links.push({
          kind: "residence",
          personId: person.id,
          name: person.name,
          countryCode: country.code,
          city: city.key.endsWith("|") ? null : city.name,
          date: null,
          approximate: false,
          detail: `adresse actuelle du carnet (${person.kinds.map((k) => ADDRESS_KIND_LABEL[k].toLowerCase()).join(", ")}), non datée`,
          tripId: null,
        });
      }
    }
  }

  const places = (
    await db.query<{ name: string; city: string | null; countryCode: string | null }>(
      `SELECT i.title AS name, p.city, p.country_code AS "countryCode" FROM places p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.kind NOT IN ('country', 'region')`,
    )
  ).rows;
  const encounters = (
    await db.query<{ day: string; approximate: boolean; place: string; reason: string | null; people: { id: string; name: string }[] }>(
      `SELECT to_char(x.occurred_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day, x.approximate, x.place, x.reason,
              coalesce((SELECT json_agg(json_build_object('id', i.id, 'name', i.title) ORDER BY i.title)
                          FROM crm_encounter_people ep JOIN crm_people p ON p.item_id = ep.person_id
                          JOIN items i ON i.id = coalesce(p.merged_into, p.item_id)
                         WHERE ep.encounter_id = x.id AND i.archived_at IS NULL), '[]') AS people
         FROM crm_encounters x WHERE x.place IS NOT NULL ORDER BY x.occurred_at DESC LIMIT 5000`,
    )
  ).rows;
  let unplacedEncounters = 0;
  for (const e of encounters) {
    const at = locateText(e.place, places);
    if (!at) {
      unplacedEncounters++;
      continue;
    }
    for (const person of e.people) {
      links.push({
        kind: "encounter",
        personId: person.id,
        name: person.name,
        countryCode: at.countryCode,
        city: at.city,
        date: e.day,
        approximate: e.approximate,
        detail: [`lieu noté : ${e.place}`, e.reason].filter(Boolean).join(" · "),
        tripId: null,
      });
    }
  }

  const shared = (
    await db.query<{
      trip_id: string;
      title: string;
      starts_on: string | null;
      person_id: string;
      name: string;
      place: string | null;
      city: string | null;
      country_code: string | null;
      day: string | null;
    }>(
      `SELECT t.item_id::text AS trip_id, ti.title, t.starts_on::text, pi.id::text AS person_id, pi.title AS name,
              si.title AS place, pl.city, pl.country_code, coalesce(s.arrive_on, t.starts_on)::text AS day
         FROM trip_companions c
         JOIN trips t ON t.item_id = c.trip_id JOIN items ti ON ti.id = t.item_id
         JOIN crm_people p ON p.item_id = c.person_id JOIN items pi ON pi.id = coalesce(p.merged_into, p.item_id)
         LEFT JOIN trip_stops s ON s.trip_id = t.item_id AND (c.stop_id IS NULL OR s.id = c.stop_id)
         LEFT JOIN places pl ON pl.item_id = s.place_id LEFT JOIN items si ON si.id = s.place_id AND si.archived_at IS NULL
        WHERE ti.archived_at IS NULL AND pi.archived_at IS NULL
        ORDER BY t.starts_on NULLS LAST, s.position, pi.title`,
    )
  ).rows;
  const trips = new Map<string, TravelNetwork["trips"][number]>();
  for (const r of shared) {
    const trip = trips.get(r.trip_id) ?? { id: r.trip_id, title: r.title, startsOn: r.starts_on, companions: [] };
    if (!trip.companions.includes(r.person_id)) trip.companions.push(r.person_id);
    trips.set(r.trip_id, trip);
    // Un voyage à venir est une intention : il ne place personne sur la carte.
    if (!r.place || (r.starts_on && r.starts_on > today)) continue;
    links.push({
      kind: "trip",
      personId: r.person_id,
      name: r.name,
      countryCode: r.country_code,
      city: r.city ?? r.place,
      date: r.day,
      approximate: false,
      detail: r.title,
      tripId: r.trip_id,
    });
  }

  const network = await myNetwork(db);
  const groupsOf: Record<string, string[]> = {};
  for (const node of network.nodes) if (node.kind === "person" && node.groups.length) groupsOf[node.id] = node.groups;
  for (const p of network.periphery)
    if (p.group && p.group !== "sans-cercle") groupsOf[p.id] = [...new Set([...(groupsOf[p.id] ?? []), p.group])];
  return {
    enabled: true,
    links,
    groupsOf,
    groups: network.groups.filter((g) => g.key !== "sans-cercle").map((g) => ({ key: g.key, label: g.label })),
    unplacedEncounters,
    trips: [...trips.values()],
  };
}

// ── Regroupement et chiffres (purs) ───────────────────────────────────

export type NetworkFilter = { kinds?: readonly LinkKind[]; group?: string | null; countryCode?: string | null; personId?: string | null };

export type NetworkCity = { name: string | null; people: { id: string; name: string; links: NetworkLink[] }[] };
export type NetworkCountry = { code: string | null; name: string; people: number; cities: NetworkCity[] };
export type NetworkView = { countries: NetworkCountry[]; people: number; links: number };

/** Par pays puis par ville ; une personne compte une fois par ville, par pays et au total, quel que soit son nombre de liens. */
export function groupNetwork(network: TravelNetwork, filter: NetworkFilter = {}): NetworkView {
  const kept = network.links.filter(
    (l) =>
      (!filter.kinds?.length || filter.kinds.includes(l.kind)) &&
      (!filter.group || (network.groupsOf[l.personId] ?? []).includes(filter.group)) &&
      (!filter.countryCode || l.countryCode === filter.countryCode) &&
      (!filter.personId || l.personId === filter.personId),
  );
  const countries = new Map<string, { code: string | null; people: Set<string>; cities: Map<string, NetworkCity> }>();
  const everyone = new Set<string>();
  for (const link of kept) {
    everyone.add(link.personId);
    const country = countries.get(link.countryCode ?? "?") ?? {
      code: link.countryCode,
      people: new Set<string>(),
      cities: new Map<string, NetworkCity>(),
    };
    countries.set(link.countryCode ?? "?", country);
    country.people.add(link.personId);
    const key = link.city ? normName(link.city) : "";
    const city: NetworkCity = country.cities.get(key) ?? { name: link.city, people: [] };
    country.cities.set(key, city);
    const person = city.people.find((p) => p.id === link.personId);
    if (person) person.links.push(link);
    else city.people.push({ id: link.personId, name: link.name, links: [link] });
  }
  const byName = (a: string | null, b: string | null) => (a ?? "~").localeCompare(b ?? "~", "fr");
  return {
    people: everyone.size,
    links: kept.length,
    countries: [...countries.values()]
      .map((c) => ({
        code: c.code,
        name: c.code ? countryName(c.code) : "Pays non précisé",
        people: c.people.size,
        cities: [...c.cities.values()]
          .map((city) => ({ ...city, people: city.people.sort((a, b) => byName(a.name, b.name)) }))
          .sort((a, b) => byName(a.name, b.name)),
      }))
      .sort((a, b) => b.people - a.people || byName(a.name, b.name)),
  };
}

export type NetworkStats = {
  countriesWithContacts: number;
  encountersByCountry: { code: string; count: number }[];
  companions: { id: string; name: string; trips: number }[];
  sharedTrips: number;
  /** Destinations (pays) de voyages partagés et confirmés. */
  sharedCountries: string[];
};

export function networkStats(network: TravelNetwork): NetworkStats {
  const countries = new Set(network.links.map((l) => l.countryCode).filter((c): c is string => Boolean(c)));
  const encounters = new Map<string, number>();
  for (const l of network.links)
    if (l.kind === "encounter" && l.countryCode) encounters.set(l.countryCode, (encounters.get(l.countryCode) ?? 0) + 1);
  const names = new Map(network.links.map((l) => [l.personId, l.name]));
  const companions = new Map<string, number>();
  for (const trip of network.trips) for (const id of trip.companions) companions.set(id, (companions.get(id) ?? 0) + 1);
  return {
    countriesWithContacts: countries.size,
    encountersByCountry: [...encounters.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
    companions: [...companions.entries()]
      .map(([id, trips]) => ({ id, name: names.get(id) ?? "Personne du carnet", trips }))
      .sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name, "fr")),
    sharedTrips: network.trips.length,
    sharedCountries: [...new Set(network.links.filter((l) => l.kind === "trip" && l.countryCode).map((l) => l.countryCode!))].sort(),
  };
}
