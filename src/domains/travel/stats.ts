import { CAPITALS, MEDITERRANEAN } from "./capitals";
import { normName } from "./names";
import { addDays, daysBetween } from "../../lib/time";
import { CONTINENT_LABELS, CONTINENTS, continentOf, countriesOf, EU_MEMBERS, type Continent } from "./continents";
import { COUNTRY_CODES, countryName } from "./countries";
import type { PlaceKind } from "./format";
import { haversineKm } from "./geo";
import { distinctSpending, formatBudget, formatMoney, needsRate } from "./money";
import { distinctSport, sportSummary, type SportPart } from "./sport-totals";

/**
 * Statistiques et chronologie de l'atlas (24/12/2026). Pur : des faits en
 * entrée, des chiffres en sortie.
 *
 * Chaque chiffre porte les éléments qui le composent (`items`), sa méthode et
 * sa nature : exact, estimé, ou indisponible. Zéro n'est pas « inconnu » : un
 * chiffre que les données ne permettent pas de calculer vaut `null`, jamais 0.
 *
 * Deux règles tiennent tout le fichier :
 *  - une visite DATÉE (étape d'un voyage, jour de visite d'un lieu) entre dans
 *    la chronologie ; un lieu « confirmé sans date » compte dans les totaux de
 *    toujours, jamais dans une année ;
 *  - une distance est géodésique, entre étapes connues, et dite « à vol
 *    d'oiseau » ; les distances au domicile de la source ne s'additionnent pas.
 */
export type AtlasPlace = {
  id: string;
  name: string;
  kind: PlaceKind;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  firstVisitedOn: string | null;
  lastVisitedOn: string | null;
  presence: "to_confirm" | "confirmed" | "wishlist" | null;
  /** Indication de la source (Pin Traveler), en mètres. */
  distanceFromHomeM: number | null;
};
export type AtlasStop = { placeId: string; arriveOn: string | null; leaveOn: string | null };
export type AtlasTrip = { id: string; title: string; startsOn: string | null; endsOn: string | null; stops: AtlasStop[] };
export type AtlasFacts = { places: AtlasPlace[]; trips: AtlasTrip[] };

/** Bornes comprises ; `null` : depuis toujours. */
export type Period = { from: string; to: string } | null;

export type FigureItem = { kind: "place" | "trip" | "country"; id: string; label: string; detail?: string };
export type Figure = {
  id: string;
  label: string;
  /** `null` : indisponible (à ne pas lire comme zéro). */
  value: number | null;
  /** Le chiffre tel qu'il se lit (« 3 / 27 », « 1 240 km »). */
  text: string;
  nature: "exact" | "estimate" | "unavailable";
  method: string;
  items: FigureItem[];
};
export type StatSection = { id: string; title: string; figures: Figure[] };
export type YearRow = { year: number; trips: number; nights: number; km: number; newCountries: string[]; places: number };
export type Coverage = {
  /** Premier et dernier jour documentés. */
  from: string | null;
  to: string | null;
  datedTrips: number;
  undatedTrips: number;
  datedPlaces: number;
  confirmedUndated: number;
  toConfirm: number;
};
export type AtlasStats = { period: Period; coverage: Coverage; sections: StatSection[]; years: YearRow[] };

export const EARTH_KM = 40_075;

const number = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 });
const km = (value: number) => `${number.format(Math.round(value))} km`;
const placeItem = (p: AtlasPlace, detail?: string): FigureItem => ({
  kind: "place",
  id: p.id,
  label: p.name,
  detail: detail ?? (p.countryCode ? countryName(p.countryCode) : undefined),
});
const tripItem = (t: AtlasTrip, detail?: string): FigureItem => ({ kind: "trip", id: t.id, label: t.title, detail });
const countryItem = (code: string, detail?: string): FigureItem => ({ kind: "country", id: code, label: countryName(code), detail });
const unavailable = (id: string, label: string, method: string): Figure => ({
  id,
  label,
  value: null,
  text: "indisponible",
  nature: "unavailable",
  method,
  items: [],
});

export function periodOfYears(from: number, to: number): Period {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return { from: `${a}-01-01`, to: `${b}-12-31` };
}

const overlaps = (from: string, to: string, period: Period) => !period || (from <= period.to && to >= period.from);

/** Les nuits d'un séjour : chaque jour sauf celui du départ. Bornées à la période. */
function nightsOf(from: string, to: string, period: Period, today: string): string[] {
  const nights: string[] = [];
  const end = to > today ? today : to;
  for (let day = from; day < end; day = addDays(day, 1)) if (!period || (day >= period.from && day <= period.to)) nights.push(day);
  return nights;
}

/** Longueur d'un voyage entre ses étapes situées, dans l'ordre : géodésique, donc un minimum. */
export function tripKm(trip: AtlasTrip, places: ReadonlyMap<string, AtlasPlace>): number {
  let total = 0;
  let previous: AtlasPlace | null = null;
  for (const stop of trip.stops) {
    const place = places.get(stop.placeId);
    if (!place || place.latitude === null || place.longitude === null) continue;
    if (previous && previous.id !== place.id)
      total += haversineKm(
        { latitude: previous.latitude!, longitude: previous.longitude! },
        { latitude: place.latitude, longitude: place.longitude },
      );
    previous = place;
  }
  return total;
}

/** Les liaisons d'un voyage : ses étapes situées, dans l'ordre, en [longitude, latitude]. Estimées, jamais observées. */
export function tripRoute(trip: AtlasTrip, places: ReadonlyMap<string, AtlasPlace>): [number, number][] {
  const line: [number, number][] = [];
  for (const stop of trip.stops) {
    const place = places.get(stop.placeId);
    if (!place || place.latitude === null || place.longitude === null) continue;
    const last = line.at(-1);
    if (!last || last[0] !== place.longitude || last[1] !== place.latitude) line.push([place.longitude, place.latitude]);
  }
  return line;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export type Visit = { place: AtlasPlace; from: string; to: string; tripId: string | null };

/** Toutes les visites datées et passées : étapes des voyages commencés, puis jours de visite des lieux hors voyage. */
export function datedVisits(facts: AtlasFacts, today: string): Visit[] {
  const places = new Map(facts.places.map((p) => [p.id, p]));
  const visits: Visit[] = [];
  const inTrip = new Set<string>();
  for (const trip of facts.trips) {
    if (!trip.startsOn || !trip.endsOn || trip.startsOn > today) continue;
    for (const stop of trip.stops) {
      const place = places.get(stop.placeId);
      if (!place) continue;
      const from = stop.arriveOn ?? trip.startsOn;
      if (from > today) continue;
      visits.push({ place, from, to: stop.leaveOn ?? trip.endsOn, tripId: trip.id });
      inTrip.add(place.id);
    }
  }
  for (const place of facts.places) {
    if (!place.firstVisitedOn || place.firstVisitedOn > today) continue;
    const covered = visits.some(
      (v) => v.place.id === place.id && v.from <= place.firstVisitedOn! && v.to >= (place.lastVisitedOn ?? place.firstVisitedOn!),
    );
    if (covered) continue;
    // Un lieu ne garde que son premier et son dernier jour : deux visites ponctuelles, jamais un séjour continu entre les deux.
    visits.push({ place, from: place.firstVisitedOn, to: place.firstVisitedOn, tripId: null });
    if (place.lastVisitedOn && place.lastVisitedOn !== place.firstVisitedOn && place.lastVisitedOn <= today && !inTrip.has(place.id))
      visits.push({ place, from: place.lastVisitedOn, to: place.lastVisitedOn, tripId: null });
  }
  return visits.sort((a, b) => a.from.localeCompare(b.from) || a.place.name.localeCompare(b.place.name, "fr"));
}

/** Jours d'un voyage, départ et retour compris ; un voyage en cours s'arrête à aujourd'hui. */
function tripDays(trip: AtlasTrip, today: string): number {
  const end = trip.endsOn! > today ? today : trip.endsOn!;
  let days = 0;
  for (let day = trip.startsOn!; day <= end; day = addDays(day, 1)) days++;
  return days;
}

function budgetFigure(trips: readonly AtlasTrip[], extras: StatsExtras | undefined, today: string): Figure {
  const label = "Dépensé en voyage";
  if (!extras) return unavailable("budget", label, "Les dépenses n'ont pas été lues pour ce calcul.");
  if (extras.money === null) return unavailable("budget", label, "Le module Finances est éteint : aucune dépense n'est lue.");
  const spent = trips.map((trip) => ({ trip, money: extras.money![trip.id] })).filter((t) => t.money && t.money.spentCents > 0);
  if (!spent.length)
    return unavailable(
      "budget",
      label,
      "Aucune dépense n'est rattachée à un voyage de la période. Elles se rattachent dans Finances ou sur la fiche du voyage.",
    );
  // Les dépenses viennent du compte : elles sont en euros, quelle que soit la monnaie du budget du voyage.
  const { cents: total, shared } = distinctSpending(spent.map((t) => t.money!.parts ?? [{ id: t.trip.id, cents: t.money!.spentCents }]));
  const days = spent.reduce((sum, t) => sum + tripDays(t.trip, today), 0);
  const without = trips.length - spent.length;
  const unrated = spent.filter((t) => needsRate(budgetOf(t.money!))).length;
  return {
    id: "budget",
    label,
    value: total / 100,
    text: `${formatMoney(total, "EUR")} · ${formatMoney(Math.round(total / days), "EUR")} par jour`,
    nature: "exact",
    method: `Dépenses rattachées aux voyages de la période, en euros (celles du compte), divisées par leurs jours (départ et retour compris), sur ${spent.length} voyage${spent.length > 1 ? "s" : ""}. Un remboursement relié se déduit.${
      without
        ? ` ${without} voyage${without > 1 ? "s" : ""} sans dépense rattachée ${without > 1 ? "ne sont pas comptés" : "n'est pas compté"} : la moyenne par jour ne vaut que pour les autres.`
        : ""
    }${
      shared
        ? ` ${shared} dépense${shared > 1 ? "s reliées" : " reliée"} à deux voyages ${shared > 1 ? "comptent" : "compte"} une seule fois dans le total.`
        : ""
    }${
      unrated
        ? ` ${unrated} budget${unrated > 1 ? "s" : ""} dans une autre monnaie ${unrated > 1 ? "n'ont" : "n'a"} pas de taux noté : ${unrated > 1 ? "ils ne sont pas convertis" : "il n'est pas converti"}.`
        : ""
    }`,
    items: spent.map((t) => {
      const perDay = formatMoney(Math.round(t.money!.spentCents / tripDays(t.trip, today)), "EUR");
      const planned = formatBudget(budgetOf(t.money!));
      return tripItem(t.trip, `${formatMoney(t.money!.spentCents, "EUR")} · ${perDay} par jour${planned ? ` · prévu ${planned}` : ""}`);
    }),
  };
}

function sportFigure(trips: readonly AtlasTrip[], extras: StatsExtras | undefined): Figure {
  const label = "Sport en voyage";
  if (!extras || extras.sport === undefined) return unavailable("sport", label, "Le sport n'a pas été lu pour ce calcul.");
  if (extras.sport === null) return unavailable("sport", label, "Module Sport éteint : aucune séance n'est lue.");
  const active = trips.map((trip) => ({ trip, parts: extras.sport![trip.id] ?? [] })).filter((t) => t.parts.length > 0);
  if (!active.length) return unavailable("sport", label, "Aucune séance de sport pendant les dates d'un voyage de la période.");
  const total = distinctSport(active.map((t) => t.parts));
  return {
    id: "sport",
    label,
    value: total.count,
    text: sportSummary(total),
    // Les dates sont sûres, le lieu ne l'est pas : la séance a été faite pendant le voyage, pas forcément sur place.
    nature: "estimate",
    method: `Séances faites entre le premier et le dernier jour des voyages de la période (heure de Bruxelles), sur ${active.length} voyage${active.length > 1 ? "s" : ""} parmi ${trips.length}. Rapprochées par les dates seulement : SYLAS ne lit pas où une séance a eu lieu. Une séance faite pendant deux voyages qui se chevauchent compte une fois.`,
    items: active.map((t) => tripItem(t.trip, sportSummary(distinctSport([t.parts])))),
  };
}

function memoriesFigure(trips: readonly AtlasTrip[], extras: StatsExtras | undefined): Figure {
  const label = "Photos de voyage";
  if (!extras) return unavailable("memories", label, "Les photos n'ont pas été lues pour ce calcul.");
  const withPhotos = trips.map((trip) => ({ trip, photos: extras.photos[trip.id] })).filter((t) => t.photos && t.photos.total > 0);
  if (!withPhotos.length)
    return unavailable(
      "memories",
      label,
      "Aucune photo n'est rattachée à un voyage de la période : elles viennent d'Immich, quand il est branché.",
    );
  const total = withPhotos.reduce((sum, t) => sum + t.photos!.total, 0);
  const favorites = withPhotos.reduce((sum, t) => sum + t.photos!.favorites, 0);
  return {
    id: "memories",
    label,
    value: total,
    text: `${number.format(total)} photo${total > 1 ? "s" : ""}, dont ${number.format(favorites)} favorite${favorites > 1 ? "s" : ""}`,
    nature: "exact",
    method: `Photos qu'Immich a rattachées aux voyages de la période, sur ${withPhotos.length} voyage${withPhotos.length > 1 ? "s" : ""} parmi ${trips.length}. SYLAS ne lit que leur nombre.`,
    items: withPhotos.map((t) =>
      tripItem(
        t.trip,
        `${t.photos!.total} photo${t.photos!.total > 1 ? "s" : ""}${t.photos!.favorites ? `, ${t.photos!.favorites} favorite${t.photos!.favorites > 1 ? "s" : ""}` : ""}`,
      ),
    ),
  };
}

/**
 * Dépensé (toujours en euros) et prévu (dans la monnaie du budget, avec son taux s'il est noté) pour un voyage.
 * `parts` : les dépenses une à une, sans libellé, pour ne pas compter deux fois celle qui est reliée à deux voyages.
 */
export type TripMoney = {
  spentCents: number;
  budgetCents: number | null;
  currency: string;
  rate?: number | null;
  parts?: readonly { id: string; cents: number }[];
};
const budgetOf = (m: TripMoney) => ({ cents: m.budgetCents, currency: m.currency, rate: m.rate ?? null });
/** Ce que les statistiques ne tirent pas des lieux et des voyages : lu ailleurs par `loadStatsExtras`. */
export type StatsExtras = {
  /** Dépensé et prévu par voyage. `null` : module Finances éteint. */
  money: Readonly<Record<string, TripMoney>> | null;
  /** Photos par voyage, lues dans Immich. Vide s'il n'est pas branché. */
  photos: Readonly<Record<string, { total: number; favorites: number }>>;
  /** Séances de sport par voyage, rapprochées par les dates. `null` : module Sport éteint ; absent : pas lu. */
  sport?: Readonly<Record<string, readonly SportPart[]>> | null;
};

export function computeAtlasStats(facts: AtlasFacts, options: { period?: Period; today: string; extras?: StatsExtras }): AtlasStats {
  const { today } = options;
  const period = options.period ?? null;
  const places = new Map(facts.places.map((p) => [p.id, p]));
  const allVisits = datedVisits(facts, today);
  const visits = allVisits.filter((v) => overlaps(v.from, v.to, period));
  const datedTrips = facts.trips.filter((t) => t.startsOn && t.endsOn && t.startsOn <= today);
  const trips = datedTrips.filter((t) => overlaps(t.startsOn!, t.endsOn!, period)).sort((a, b) => a.startsOn!.localeCompare(b.startsOn!));
  const confirmedUndated = facts.places.filter((p) => p.presence === "confirmed" && !p.firstVisitedOn);
  const toConfirm = facts.places.filter((p) => p.presence === "to_confirm" && !p.firstVisitedOn);
  const wishes = facts.places.filter((p) => p.presence === "wishlist" && !p.firstVisitedOn);

  // Lieux visités : datés dans la période, plus — depuis toujours seulement — ceux qu'Alex a confirmés sans date.
  const visited = new Map<string, AtlasPlace>();
  for (const v of visits) visited.set(v.place.id, v.place);
  if (!period) for (const p of confirmedUndated) visited.set(p.id, p);
  const visitedList = [...visited.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const scope = period ? "dans la période (visites datées seulement)" : "depuis toujours (visites datées et lieux confirmés sans date)";

  const byCountry = new Map<string, AtlasPlace[]>();
  for (const p of visitedList) if (p.countryCode) byCountry.set(p.countryCode, [...(byCountry.get(p.countryCode) ?? []), p]);
  const countries = [...byCountry.keys()].sort((a, b) => countryName(a).localeCompare(countryName(b), "fr"));
  const continents = [...new Set(countries.map((c) => continentOf(c)).filter((c): c is Continent => c !== null))];
  const eu = countries.filter((c) => EU_MEMBERS.includes(c));
  const share = (n: number, total: number) => `${n} / ${total} (${number.format((100 * n) / total)} %)`;

  const world: Figure[] = [
    {
      id: "countries",
      label: "Pays et territoires visités",
      value: countries.length,
      text: share(countries.length, COUNTRY_CODES.length),
      nature: "exact",
      method: `Pays des lieux visités ${scope}. Référentiel : les ${COUNTRY_CODES.length} codes ISO 3166-1 (territoires compris) et le Kosovo.`,
      items: countries.map((c) => countryItem(c, `${byCountry.get(c)!.length} lieu${byCountry.get(c)!.length > 1 ? "x" : ""}`)),
    },
    {
      id: "continents",
      label: "Continents",
      value: continents.length,
      text: `${continents.length} / ${CONTINENTS.length}`,
      nature: "exact",
      method: "Continents des pays visités, selon le découpage M49 des Nations unies (Chypre et la Turquie en Asie).",
      items: continents.map((c) => ({ kind: "country" as const, id: c, label: CONTINENT_LABELS[c] })),
    },
    {
      id: "eu",
      label: "Union européenne",
      value: eu.length,
      text: share(eu.length, EU_MEMBERS.length),
      nature: "exact",
      method: `États membres visités ${scope}, sur les 27 de l'Union depuis 2020.`,
      items: eu.map((c) => countryItem(c)),
    },
    {
      id: "places",
      label: "Lieux visités",
      value: visitedList.length,
      text: String(visitedList.length),
      nature: "exact",
      method: `Lieux uniques ${scope} : villes, lieux de nature, et épingles posées sur un pays ou une région entière.`,
      items: visitedList.map((p) => placeItem(p)),
    },
    {
      id: "cities",
      label: "Villes",
      value: visitedList.filter((p) => p.kind === "city").length,
      text: String(visitedList.filter((p) => p.kind === "city").length),
      nature: "exact",
      method: "Lieux visités dont la sorte est « Ville ». La sorte d'une épingle importée est déduite de sa ligne ; corrige-la dans Lieux.",
      items: visitedList.filter((p) => p.kind === "city").map((p) => placeItem(p)),
    },
    {
      id: "trips",
      label: "Voyages",
      value: trips.length,
      text: String(trips.length),
      nature: "exact",
      method: "Voyages datés et commencés qui touchent la période. Un voyage sans dates (une idée) n'est pas compté.",
      items: trips.map((t) => tripItem(t, `${t.startsOn} → ${t.endsOn}`)),
    },
    {
      id: "stays",
      label: "Séjours (étapes)",
      value: visits.filter((v) => v.tripId).length,
      text: String(visits.filter((v) => v.tripId).length),
      nature: "exact",
      method: "Étapes datées des voyages de la période. Deux étapes dans la même ville comptent deux séjours.",
      items: visits.filter((v) => v.tripId).map((v) => placeItem(v.place, `${v.from} → ${v.to}`)),
    },
  ];
  if (!period) {
    world.push(
      {
        id: "to_confirm",
        label: "Lieux à confirmer",
        value: toConfirm.length,
        text: String(toConfirm.length),
        nature: "exact",
        method:
          "Épingles importées sans visite datée, que tu n'as ni confirmées ni rangées en souhait. Elles ne comptent dans aucun total.",
        items: toConfirm.map((p) => placeItem(p)),
      },
      {
        id: "wishlist",
        label: "Souhaits",
        value: wishes.length,
        text: String(wishes.length),
        nature: "exact",
        method: "Lieux marqués « souhait », jamais visités.",
        items: wishes.map((p) => placeItem(p)),
      },
    );
  }

  const geography: Figure[] = CONTINENTS.filter((c) => c !== "antarctica" || continents.includes(c)).map((continent) => {
    const total = countriesOf(continent).length;
    const mine = countries.filter((c) => continentOf(c) === continent);
    return {
      id: `continent-${continent}`,
      label: CONTINENT_LABELS[continent],
      value: mine.length,
      text: share(mine.length, total),
      nature: "exact" as const,
      method: `Pays et territoires visités ${scope}, sur les ${total} codes ISO rangés en ${CONTINENT_LABELS[continent]} (découpage M49).`,
      items: mine.map((c) => countryItem(c)),
    };
  });
  const located = visitedList.filter((p) => p.latitude !== null && p.longitude !== null);
  const extreme = (
    id: string,
    label: string,
    pick: (a: AtlasPlace, b: AtlasPlace) => AtlasPlace,
    read: (p: AtlasPlace) => string,
  ): Figure => {
    if (!located.length) return unavailable(id, label, "Aucun lieu visité n'a de coordonnées.");
    const place = located.reduce(pick);
    return {
      id,
      label,
      value: 1,
      text: `${place.name} (${read(place)})`,
      nature: "exact",
      method: `Parmi les ${located.length} lieux visités situés ${scope}.`,
      items: [placeItem(place)],
    };
  };
  const lat = (p: AtlasPlace) => `${number.format(Math.abs(p.latitude!))}° ${p.latitude! >= 0 ? "N" : "S"}`;
  const lng = (p: AtlasPlace) => `${number.format(Math.abs(p.longitude!))}° ${p.longitude! >= 0 ? "E" : "O"}`;
  geography.push(
    extreme("north", "Le plus au nord", (a, b) => (b.latitude! > a.latitude! ? b : a), lat),
    extreme("south", "Le plus au sud", (a, b) => (b.latitude! < a.latitude! ? b : a), lat),
    extreme("east", "Le plus à l'est", (a, b) => (b.longitude! > a.longitude! ? b : a), lng),
    extreme("west", "Le plus à l'ouest", (a, b) => (b.longitude! < a.longitude! ? b : a), lng),
  );
  const withDistance = visitedList.filter((p) => p.distanceFromHomeM !== null);
  if (withDistance.length) {
    const far = withDistance.reduce((a, b) => (b.distanceFromHomeM! > a.distanceFromHomeM! ? b : a));
    geography.push({
      id: "farthest",
      label: "Le plus loin du domicile",
      value: Math.round(far.distanceFromHomeM! / 1000),
      text: `${far.name} (${km(far.distanceFromHomeM! / 1000)})`,
      nature: "estimate",
      method: `Indication de Pin Traveler, à vol d'oiseau, pour ${withDistance.length} lieux visités sur ${visitedList.length}. Ce n'est pas une distance parcourue, et ces distances ne s'additionnent pas.`,
      items: [placeItem(far)],
    });
  } else
    geography.push(
      unavailable(
        "farthest",
        "Le plus loin du domicile",
        "Aucune distance au domicile n'est connue : la source ne l'a pas donnée, et SYLAS ne garde pas ton adresse pour la calculer.",
      ),
    );
  const distances = trips.map((t) => ({ trip: t, km: tripKm(t, places) })).filter((d) => d.km > 0);
  const totalKm = distances.reduce((n, d) => n + d.km, 0);
  geography.push(
    distances.length
      ? {
          id: "km",
          label: "Kilomètres entre étapes, à vol d'oiseau",
          value: Math.round(totalKm),
          text: totalKm / EARTH_KM >= 0.1 ? `${km(totalKm)} (${number.format(totalKm / EARTH_KM)} tour du monde)` : km(totalKm),
          nature: "estimate",
          method: `Distance géodésique entre les étapes situées de ${distances.length} voyage${distances.length > 1 ? "s" : ""} sur ${trips.length}, dans l'ordre. Sans les trajets depuis et vers le domicile, ni les détours : un minimum. Un tour du monde : ${number.format(EARTH_KM)} km.`,
          items: distances.map((d) => tripItem(d.trip, km(d.km))),
        }
      : unavailable("km", "Kilomètres entre étapes, à vol d'oiseau", "Il faut un voyage avec au moins deux étapes situées."),
  );
  const ranking = [...byCountry.entries()].sort(
    (a, b) => b[1].length - a[1].length || countryName(a[0]).localeCompare(countryName(b[0]), "fr"),
  );
  if (ranking.length)
    geography.push({
      id: "ranking",
      label: "Pays le plus exploré",
      value: ranking[0]![1].length,
      text: `${countryName(ranking[0]![0])} (${ranking[0]![1].length} lieux)`,
      nature: "exact",
      method: `Classement des pays par nombre de lieux visités ${scope}.`,
      items: ranking.slice(0, 15).map(([code, list]) => countryItem(code, `${list.length} lieu${list.length > 1 ? "x" : ""}`)),
    });

  // Nuits : l'union des nuits des voyages, pour qu'un chevauchement ne compte pas double.
  const nightSet = new Set<string>();
  const tripNights = trips.map((t) => {
    const nights = nightsOf(t.startsOn!, t.endsOn!, period, today);
    for (const night of nights) nightSet.add(night);
    return { trip: t, nights: nights.length, whole: Math.max(0, daysBetween(t.startsOn!, t.endsOn! > today ? today : t.endsOn!)) };
  });
  const durations = tripNights.map((t) => t.whole);
  const firstVisitByCountry = new Map<string, string>();
  for (const v of allVisits)
    if (v.place.countryCode && !firstVisitByCountry.has(v.place.countryCode)) firstVisitByCountry.set(v.place.countryCode, v.from);
  const discovered = [...firstVisitByCountry.entries()].filter(([, day]) => !period || (day >= period.from && day <= period.to));
  const time: Figure[] = [
    {
      id: "nights",
      label: "Nuits en voyage",
      value: nightSet.size,
      text: `${nightSet.size} nuit${nightSet.size > 1 ? "s" : ""}`,
      nature: "exact",
      method:
        "Union des nuits des voyages datés (chaque jour sauf celui du départ) : deux voyages qui se chevauchent ne comptent pas double. Les lieux confirmés sans date n'ajoutent aucune nuit.",
      items: tripNights.map((t) => tripItem(t.trip, `${t.nights} nuit${t.nights > 1 ? "s" : ""}`)),
    },
    durations.length
      ? {
          id: "duration",
          label: "Durée d'un voyage",
          value: median(durations),
          text: `médiane ${number.format(median(durations))} nuits · moyenne ${number.format(durations.reduce((a, b) => a + b, 0) / durations.length)}`,
          nature: "exact",
          method: `Sur ${durations.length} voyage${durations.length > 1 ? "s" : ""} daté${durations.length > 1 ? "s" : ""}, durée entière de chacun. Le plus long et le plus court sont en tête et en queue de liste.`,
          items: [...tripNights].sort((a, b) => b.whole - a.whole).map((t) => tripItem(t.trip, `${t.whole} nuit${t.whole > 1 ? "s" : ""}`)),
        }
      : unavailable("duration", "Durée d'un voyage", "Aucun voyage daté dans la période."),
    {
      id: "new_countries",
      label: "Nouveaux pays",
      value: discovered.length,
      text: String(discovered.length),
      nature: "exact",
      method:
        "Pays dont la première visite DOCUMENTÉE (datée) tombe dans la période. Un pays seulement confirmé sans date n'a pas de première visite connue.",
      items: discovered.map(([code, day]) => countryItem(code, day)),
    },
  ];
  if (trips.length >= 2) {
    let gap = { days: -1, after: trips[0]!, before: trips[1]! };
    for (let i = 1; i < trips.length; i++) {
      const days = daysBetween(trips[i - 1]!.endsOn!, trips[i]!.startsOn!);
      if (days > gap.days) gap = { days, after: trips[i - 1]!, before: trips[i]! };
    }
    time.push({
      id: "gap",
      label: "Plus longue période sans voyage",
      value: Math.max(0, gap.days),
      text: `${Math.max(0, gap.days)} jours`,
      nature: "estimate",
      method: "Entre la fin d'un voyage daté et le début du suivant. Estimation : seuls les voyages documentés comptent.",
      items: [tripItem(gap.after, `fin le ${gap.after.endsOn}`), tripItem(gap.before, `début le ${gap.before.startsOn}`)],
    });
  } else time.push(unavailable("gap", "Plus longue période sans voyage", "Il faut au moins deux voyages datés."));
  if (!period)
    time.push({
      id: "undated",
      label: "Lieux visités hors chronologie",
      value: confirmedUndated.length,
      text: String(confirmedUndated.length),
      nature: "exact",
      method: "Lieux que tu as confirmés sans date : ils comptent depuis toujours, dans aucune année.",
      items: confirmedUndated.map((p) => placeItem(p)),
    });

  // Capitales : reconnues au nom du lieu, dans le bon pays. Une estimation, dite comme telle.
  const capitalPlaces = visitedList.filter(
    (p) => p.countryCode && CAPITALS[p.countryCode]?.some((name) => normName(name) === normName(p.name)),
  );
  const capitalCountries = [...new Set(capitalPlaces.map((p) => p.countryCode!))];
  const mediterranean = countries.filter((c) => MEDITERRANEAN.includes(c));
  const more: Figure[] = [
    {
      id: "capitals",
      label: "Capitales visitées",
      value: capitalCountries.length,
      text: share(capitalCountries.length, Object.keys(CAPITALS).length),
      nature: "estimate",
      method: `Lieux visités ${scope} dont le nom est celui de la capitale de leur pays, sur les ${Object.keys(CAPITALS).length} États du référentiel (membres des Nations unies, Kosovo, Palestine, Taïwan, Vatican). Reconnu au nom seulement : un lieu nommé autrement que sa ville n'est pas compté.`,
      items: capitalPlaces.map((p) => placeItem(p)),
    },
    {
      id: "mediterranean",
      label: "Pays méditerranéens",
      value: mediterranean.length,
      text: share(mediterranean.length, MEDITERRANEAN.length),
      nature: "exact",
      method: `Pays visités ${scope} parmi les ${MEDITERRANEAN.length} États riverains de la Méditerranée (territoires comme Gibraltar non comptés). Le pays est visité, pas forcément sa côte.`,
      items: mediterranean.map((c) => countryItem(c)),
    },
    budgetFigure(trips, options.extras, today),
    memoriesFigure(trips, options.extras),
    sportFigure(trips, options.extras),
  ];

  // Année par année : seulement ce qui est daté.
  const years = new Map<number, YearRow>();
  const row = (year: number) => {
    if (!years.has(year)) years.set(year, { year, trips: 0, nights: 0, km: 0, newCountries: [], places: 0 });
    return years.get(year)!;
  };
  for (const t of trips) {
    row(Number(t.startsOn!.slice(0, 4))).trips++;
    row(Number(t.startsOn!.slice(0, 4))).km += Math.round(tripKm(t, places));
  }
  for (const night of nightSet) row(Number(night.slice(0, 4))).nights++;
  for (const [code, day] of discovered) row(Number(day.slice(0, 4))).newCountries.push(code);
  const seenPerYear = new Map<number, Set<string>>();
  for (const v of visits) {
    const year = Number(v.from.slice(0, 4));
    seenPerYear.set(year, (seenPerYear.get(year) ?? new Set()).add(v.place.id));
  }
  for (const [year, set] of seenPerYear) row(year).places = set.size;

  const days = allVisits.flatMap((v) => [v.from, v.to]).sort();
  return {
    period,
    coverage: {
      from: days[0] ?? null,
      to: days.length ? (days[days.length - 1]! > today ? today : days[days.length - 1]!) : null,
      datedTrips: datedTrips.length,
      undatedTrips: facts.trips.filter((t) => !t.startsOn).length,
      datedPlaces: new Set(allVisits.map((v) => v.place.id)).size,
      confirmedUndated: confirmedUndated.length,
      toConfirm: toConfirm.length,
    },
    sections: [
      { id: "monde", title: "Monde", figures: world },
      { id: "geographie", title: "Géographie", figures: geography },
      { id: "temps", title: "Temps", figures: time },
      { id: "en-plus", title: "Capitales, Méditerranée, budget, souvenirs, sport", figures: more },
    ],
    years: [...years.values()].sort((a, b) => a.year - b.year),
  };
}

// ── Chronologie ───────────────────────────────────────────────────────

export type TimelineStop = {
  placeId: string;
  name: string;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  arriveOn: string | null;
  leaveOn: string | null;
};
export type TimelineEvent = {
  id: string;
  kind: "trip" | "visit";
  /** Premier et dernier jour. */
  from: string;
  to: string;
  title: string;
  tripId: string | null;
  nights: number;
  /** Entre étapes, à vol d'oiseau : une liaison estimée, pas un tracé observé. */
  km: number;
  stops: TimelineStop[];
  /** Pays dont c'est la première visite documentée. */
  newCountries: string[];
};
export type Timeline = { events: TimelineEvent[]; undated: { id: string; name: string; countryCode: string | null }[] };

/** Les événements datés, du plus ancien au plus récent, et à part les lieux visités sans date. */
export function buildTimeline(facts: AtlasFacts, today: string): Timeline {
  const places = new Map(facts.places.map((p) => [p.id, p]));
  const stopOf = (place: AtlasPlace, arriveOn: string | null, leaveOn: string | null): TimelineStop => ({
    placeId: place.id,
    name: place.name,
    countryCode: place.countryCode,
    latitude: place.latitude,
    longitude: place.longitude,
    arriveOn,
    leaveOn,
  });
  const events: TimelineEvent[] = [];
  for (const trip of facts.trips) {
    if (!trip.startsOn || !trip.endsOn || trip.startsOn > today) continue;
    events.push({
      id: `trip-${trip.id}`,
      kind: "trip",
      from: trip.startsOn,
      to: trip.endsOn,
      title: trip.title,
      tripId: trip.id,
      nights: Math.max(0, daysBetween(trip.startsOn, trip.endsOn > today ? today : trip.endsOn)),
      km: Math.round(tripKm(trip, places)),
      stops: trip.stops.flatMap((s) => (places.has(s.placeId) ? [stopOf(places.get(s.placeId)!, s.arriveOn, s.leaveOn)] : [])),
      newCountries: [],
    });
  }
  for (const visit of datedVisits(facts, today)) {
    if (visit.tripId) continue;
    events.push({
      id: `visit-${visit.place.id}-${visit.from}`,
      kind: "visit",
      from: visit.from,
      to: visit.to,
      title: visit.place.name,
      tripId: null,
      nights: 0,
      km: 0,
      stops: [stopOf(visit.place, visit.from, visit.to)],
      newCountries: [],
    });
  }
  events.sort((a, b) => a.from.localeCompare(b.from) || a.title.localeCompare(b.title, "fr"));
  const seen = new Set<string>();
  for (const event of events)
    for (const stop of event.stops)
      if (stop.countryCode && !seen.has(stop.countryCode)) {
        seen.add(stop.countryCode);
        event.newCountries.push(stop.countryCode);
      }
  return {
    events,
    undated: facts.places
      .filter((p) => p.presence === "confirmed" && !p.firstVisitedOn)
      .sort((a, b) => a.name.localeCompare(b.name, "fr"))
      .map((p) => ({ id: p.id, name: p.name, countryCode: p.countryCode })),
  };
}

/**
 * Les compteurs de la relecture : tout ce qui a COMMENCÉ dans la fenêtre. Les nuits sont l'union des nuits de ces
 * voyages (un chevauchement ne compte pas double). Pur, partagé par le serveur et le navigateur.
 */
export function replayTotals(events: readonly TimelineEvent[], window: { from: string | null; until: string }) {
  const countries = new Set<string>();
  const placeIds = new Set<string>();
  const nights = new Set<string>();
  let distance = 0;
  let trips = 0;
  for (const event of events) {
    if (event.from > window.until || (window.from && event.from < window.from)) continue;
    if (event.kind === "trip") {
      trips++;
      for (let day = event.from, n = 0; n < event.nights; day = addDays(day, 1), n++) nights.add(day);
    }
    distance += event.km;
    for (const stop of event.stops) {
      placeIds.add(stop.placeId);
      if (stop.countryCode) countries.add(stop.countryCode);
    }
  }
  return { countries: countries.size, places: placeIds.size, nights: nights.size, km: distance, trips };
}
