import { describe, expect, it } from "vitest";
import { CONTINENTS, continentOf, countriesOf, EU_MEMBERS } from "@/domains/travel/continents";
import { COUNTRY_CODES, isCountryCode } from "@/domains/travel/countries";
import { pinsWouldOverlap } from "@/domains/travel/geo";
import {
  buildTimeline,
  computeAtlasStats,
  periodOfYears,
  replayTotals,
  tripKm,
  type AtlasFacts,
  type AtlasPlace,
} from "@/domains/travel/stats";

/** Statistiques et chronologie de l'atlas : pures, sur des lieux fictifs. */
const place = (id: string, countryCode: string, latitude: number, longitude: number, extra: Partial<AtlasPlace> = {}): AtlasPlace => ({
  id,
  name: `Lieu ${id}`,
  kind: "city",
  countryCode,
  latitude,
  longitude,
  firstVisitedOn: null,
  lastVisitedOn: null,
  presence: null,
  distanceFromHomeM: null,
  ...extra,
});
const TODAY = "2026-12-24";
const FACTS: AtlasFacts = {
  places: [
    place("a", "MA", 35.76, -5.83, { firstVisitedOn: "2025-09-15", lastVisitedOn: "2025-09-18", distanceFromHomeM: 1_800_000 }),
    place("b", "MA", 35.17, -5.27, { firstVisitedOn: "2025-09-18", lastVisitedOn: "2025-09-26", distanceFromHomeM: 1_900_000 }),
    place("c", "PT", 38.72, -9.14, { firstVisitedOn: "2024-12-30", lastVisitedOn: "2025-01-02" }),
    place("d", "BE", 50.85, 4.35, { presence: "confirmed" }),
    place("e", "FR", 48.85, 2.35, { presence: "to_confirm" }),
    place("f", "JP", 35.68, 139.76, { presence: "wishlist" }),
    place("g", "ES", 41.38, 2.17, { firstVisitedOn: "2023-05-01", lastVisitedOn: "2026-06-10" }),
    place("h", "CY", 35.18, 33.38, { presence: "confirmed", kind: "country" }),
  ],
  trips: [
    {
      id: "t1",
      title: "Nord → Sud",
      startsOn: "2025-09-15",
      endsOn: "2025-09-26",
      stops: [
        { placeId: "a", arriveOn: "2025-09-15", leaveOn: "2025-09-18" },
        { placeId: "b", arriveOn: "2025-09-18", leaveOn: "2025-09-26" },
      ],
    },
    {
      id: "t2",
      title: "Réveillon",
      startsOn: "2024-12-30",
      endsOn: "2025-01-02",
      stops: [{ placeId: "c", arriveOn: null, leaveOn: null }],
    },
    { id: "t3", title: "Chevauchement", startsOn: "2025-09-20", endsOn: "2025-09-22", stops: [] },
    { id: "t4", title: "Une idée", startsOn: null, endsOn: null, stops: [{ placeId: "f", arriveOn: null, leaveOn: null }] },
    {
      id: "t5",
      title: "L'an prochain",
      startsOn: "2027-03-01",
      endsOn: "2027-03-05",
      stops: [{ placeId: "f", arriveOn: null, leaveOn: null }],
    },
  ],
};
const figure = (stats: ReturnType<typeof computeAtlasStats>, id: string) =>
  stats.sections.flatMap((s) => s.figures).find((f) => f.id === id)!;

describe("continents", () => {
  it("range chaque code de pays dans un seul continent", () => {
    expect(COUNTRY_CODES.filter((code) => !continentOf(code))).toEqual([]);
    expect(CONTINENTS.reduce((n, c) => n + countriesOf(c).length, 0)).toBe(COUNTRY_CODES.length);
    expect(EU_MEMBERS).toHaveLength(27);
    expect(EU_MEMBERS.every(isCountryCode)).toBe(true);
    expect([continentOf("BE"), continentOf("MA"), continentOf("CY"), continentOf("ZZ"), continentOf(null)]).toEqual([
      "europe",
      "africa",
      "asia",
      null,
      null,
    ]);
  });
});

describe("statistiques", () => {
  it("compte depuis toujours les visites datées et les lieux confirmés, jamais ceux à confirmer ni les souhaits", () => {
    const stats = computeAtlasStats(FACTS, { today: TODAY });
    expect(figure(stats, "countries")).toMatchObject({ value: 5, text: "5 / 250 (2 %)", nature: "exact" });
    expect(
      figure(stats, "countries")
        .items.map((i) => i.id)
        .sort(),
    ).toEqual(["BE", "CY", "ES", "MA", "PT"]);
    expect(figure(stats, "continents").value).toBe(3);
    expect(figure(stats, "eu")).toMatchObject({ value: 4, text: "4 / 27 (14,8 %)" });
    expect(figure(stats, "places").value).toBe(6);
    expect(figure(stats, "cities").value).toBe(5);
    expect(figure(stats, "to_confirm").items.map((i) => i.id)).toEqual(["e"]);
    expect(figure(stats, "wishlist").items.map((i) => i.id)).toEqual(["f"]);
    expect(figure(stats, "undated").value).toBe(2);
    // Une idée et un voyage à venir ne sont pas des voyages faits.
    expect(figure(stats, "trips").items.map((i) => i.id)).toEqual(["t2", "t1", "t3"]);
    expect(stats.coverage).toEqual({
      from: "2023-05-01",
      to: "2026-06-10",
      datedTrips: 3,
      undatedTrips: 1,
      datedPlaces: 4,
      confirmedUndated: 2,
      toConfirm: 1,
    });
  });

  it("déduplique les nuits qui se chevauchent et n'en invente pas entre deux visites d'un lieu", () => {
    const stats = computeAtlasStats(FACTS, { today: TODAY });
    // 11 nuits (t1) + 3 (t2) ; t3 est entièrement dans t1. Le lieu « g », vu en 2023 puis 2026, n'ajoute aucune nuit.
    expect(figure(stats, "nights").value).toBe(14);
    expect(figure(stats, "duration").text).toBe("médiane 3 nuits · moyenne 5,3");
    expect(figure(stats, "gap")).toMatchObject({ nature: "estimate", value: 256 });
    expect(stats.years.map((y) => [y.year, y.trips, y.nights, y.newCountries])).toEqual([
      [2023, 0, 0, ["ES"]],
      [2024, 1, 2, ["PT"]],
      [2025, 2, 12, ["MA"]],
      [2026, 0, 0, []],
    ]);
  });

  it("borne une période : nuits de l'année seulement, lieux confirmés sans date exclus", () => {
    const stats = computeAtlasStats(FACTS, { today: TODAY, period: periodOfYears(2025, 2025) });
    expect(
      figure(stats, "countries")
        .items.map((i) => i.id)
        .sort(),
    ).toEqual(["MA", "PT"]);
    expect(figure(stats, "nights").value).toBe(12);
    expect(figure(stats, "new_countries").items.map((i) => i.id)).toEqual(["MA"]);
    expect(stats.sections.flatMap((s) => s.figures).some((f) => f.id === "to_confirm")).toBe(false);
    expect(computeAtlasStats(FACTS, { today: TODAY, period: periodOfYears(2030, 2030) }).sections[0]!.figures[0]).toMatchObject({
      value: 0,
    });
  });

  it("mesure entre étapes à vol d'oiseau, sans additionner les distances au domicile, et dit ce qui est indisponible", () => {
    const stats = computeAtlasStats(FACTS, { today: TODAY });
    const km = figure(stats, "km");
    expect(km.nature).toBe("estimate");
    expect(km.value).toBeGreaterThan(70);
    expect(km.value).toBeLessThan(100);
    expect(km.value).toBe(Math.round(tripKm(FACTS.trips[0]!, new Map(FACTS.places.map((p) => [p.id, p])))));
    expect(figure(stats, "farthest")).toMatchObject({ value: 1900, nature: "estimate" });
    expect(figure(stats, "north").items[0]!.id).toBe("d");
    // Aucun lieu de ce jeu ne porte le nom d'une capitale ; les dépenses et les photos n'ont pas été lues.
    expect(figure(stats, "capitals")).toMatchObject({ value: 0, nature: "estimate" });
    expect(figure(stats, "budget")).toMatchObject({ value: null, nature: "unavailable" });
    const empty = computeAtlasStats({ places: [], trips: [] }, { today: TODAY });
    expect(figure(empty, "countries").value).toBe(0);
    expect(figure(empty, "km").value).toBeNull();
    expect(figure(empty, "north").value).toBeNull();
    expect(empty.coverage.from).toBeNull();
  });
});

describe("chronologie", () => {
  it("ordonne les événements datés, garde à part les visites sans date, et ne relie pas deux voyages", () => {
    const timeline = buildTimeline(FACTS, TODAY);
    expect(timeline.events.map((e) => [e.from, e.kind, e.title])).toEqual([
      ["2023-05-01", "visit", "Lieu g"],
      ["2024-12-30", "trip", "Réveillon"],
      ["2025-09-15", "trip", "Nord → Sud"],
      ["2025-09-20", "trip", "Chevauchement"],
      ["2026-06-10", "visit", "Lieu g"],
    ]);
    expect(timeline.events.map((e) => e.newCountries)).toEqual([["ES"], ["PT"], ["MA"], [], []]);
    expect(timeline.events[1]).toMatchObject({ nights: 3, km: 0 });
    expect(timeline.undated.map((p) => p.id)).toEqual(["d", "h"]);
  });

  it("recalcule les compteurs de la relecture, en cumulé ou limités à une période", () => {
    const { events } = buildTimeline(FACTS, TODAY);
    expect(replayTotals(events, { from: null, until: "2024-12-31" })).toEqual({ countries: 2, places: 2, nights: 3, km: 0, trips: 1 });
    expect(replayTotals(events, { from: null, until: "2026-12-31" })).toMatchObject({ countries: 3, places: 4, trips: 3, nights: 14 });
    expect(replayTotals(events, { from: "2025-01-01", until: "2025-12-31" })).toMatchObject({
      countries: 1,
      places: 2,
      nights: 11,
      trips: 2,
    });
    expect(replayTotals(events, { from: null, until: "2020-01-01" })).toEqual({ countries: 0, places: 0, nights: 0, km: 0, trips: 0 });
  });
});

describe("carte", () => {
  it("passe à la couche groupée dès que deux pins se toucheraient", () => {
    const at = (latitude: number, longitude: number) => ({ latitude, longitude });
    expect(pinsWouldOverlap([])).toBe(false);
    expect(pinsWouldOverlap([at(50, 4)])).toBe(false);
    // Deux villes à 300 km, seules sur la carte : séparées.
    expect(pinsWouldOverlap([at(38.72, -9.14), at(41.15, -8.61)])).toBe(false);
    // Deux repères superposés, ou deux villages voisins : ils se touchent.
    expect(pinsWouldOverlap([at(34.2, 7.9), at(34.2, 7.9)])).toBe(true);
    expect(pinsWouldOverlap([at(50.088, 4.297), at(50.047, 4.322), at(35.7, -5.8)])).toBe(true);
    // Les mêmes villes à 300 km, vues à l'échelle du monde : elles se touchent.
    expect(pinsWouldOverlap([at(38.72, -9.14), at(41.15, -8.61), at(35.68, 139.76)])).toBe(true);
  });
});
