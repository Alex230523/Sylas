import { describe, expect, it } from "vitest";
import {
  countriesOfPins,
  filterPins,
  mapFilterActive,
  mapFilterChoices,
  mapFilterQuery,
  parseMapFilter,
} from "@/domains/travel/map-filter";
import type { MapPin } from "@/domains/travel/map";

/** Filtres de la grande carte : purs, sur des lieux fictifs. */
const pin = (id: string, extra: Partial<MapPin>): MapPin => ({
  id,
  name: `Lieu ${id}`,
  kind: "city",
  city: null,
  countryCode: "PT",
  latitude: 1,
  longitude: 1,
  firstVisitedOn: null,
  lastVisitedOn: null,
  visited: false,
  status: "to_confirm",
  trips: [],
  ...extra,
});
const PINS = [
  pin("a", { status: "visited", visited: true, firstVisitedOn: "2023-05-01", lastVisitedOn: "2025-09-18" }),
  pin("b", {
    status: "visited",
    visited: true,
    firstVisitedOn: "2025-09-18",
    lastVisitedOn: "2025-09-26",
    countryCode: "MA",
    kind: "nature",
  }),
  pin("c", { status: "confirmed", countryCode: "MA" }),
  pin("d", { status: "wishlist", countryCode: "JP", kind: "country" }),
  pin("e", { status: "planned", countryCode: null }),
  pin("f", {}),
];
const ids = (params: Record<string, string | string[]>) => filterPins(PINS, parseMapFilter(params)).map((p) => p.id);

describe("filtre des favoris", () => {
  const starred = [pin("a", { favorite: true, status: "visited", visited: true }), pin("b", { favorite: false }), pin("c", {})];

  it("« favoris=1 » ne garde que les lieux favoris, et se combine aux autres filtres", () => {
    expect(filterPins(starred, parseMapFilter({ favoris: "1" })).map((p) => p.id)).toEqual(["a"]);
    expect(filterPins(starred, parseMapFilter({ favoris: "1", statut: "to_confirm" }))).toEqual([]);
    expect(filterPins(starred, parseMapFilter({})).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("compte comme un filtre, s'écrit dans l'adresse, et toute autre valeur l'ignore", () => {
    expect(mapFilterActive(parseMapFilter({ favoris: "1" }))).toBe(true);
    expect(mapFilterQuery(parseMapFilter({ favoris: "1", annee: "2025" }))).toBe("/voyages/carte?annee=2025&favoris=1");
    expect(parseMapFilter({ favoris: "oui" }).favorites).toBe(false);
    expect(mapFilterQuery(parseMapFilter({ favoris: "0" }))).toBe("/voyages/carte");
  });
});

describe("filtres de la carte", () => {
  it("sans filtre, tout ; le globe n'est pas un filtre", () => {
    expect(ids({})).toEqual(["a", "b", "c", "d", "e", "f"]);
    const globe = parseMapFilter({ vue: "globe" });
    expect(globe.globe).toBe(true);
    expect(mapFilterActive(globe)).toBe(false);
  });

  it("année : première ou dernière visite datée, jamais les années entre les deux ni un lieu sans date", () => {
    expect(ids({ annee: "2025" })).toEqual(["a", "b"]);
    expect(ids({ annee: "2023" })).toEqual(["a"]);
    expect(ids({ annee: "2024" })).toEqual([]);
  });

  it("pays, sorte et statuts se combinent", () => {
    expect(ids({ pays: "ma" })).toEqual(["b", "c"]);
    expect(ids({ pays: "MA", statut: "confirmed" })).toEqual(["c"]);
    expect(ids({ sorte: "nature" })).toEqual(["b"]);
    expect(ids({ statut: ["wishlist", "planned"] })).toEqual(["d", "e"]);
    expect(ids({ annee: "2025", pays: "PT" })).toEqual(["a"]);
  });

  it("une valeur inconnue est ignorée ; tous les statuts cochés ne filtrent rien", () => {
    const f = parseMapFilter({ annee: "deux mille", pays: "ZZ", sorte: "chateau", statut: ["inconnu"], vue: "cube" });
    expect(f).toEqual({ year: null, country: null, kind: null, statuses: [], favorites: false, globe: false });
    expect(mapFilterActive(parseMapFilter({ statut: ["visited", "confirmed", "planned", "to_confirm", "wishlist"] }))).toBe(false);
    expect(parseMapFilter({ annee: ["2025", "2024"] }).year).toBe(2025);
    expect(parseMapFilter({ annee: "1200" }).year).toBeNull();
  });

  it("les choix proposés viennent des lieux d'Alex", () => {
    expect(mapFilterChoices(PINS)).toEqual({
      years: [2025, 2023],
      countries: ["PT", "MA", "JP"],
      kinds: ["city", "nature", "country"],
      statuses: ["visited", "confirmed", "planned", "to_confirm", "wishlist"],
    });
    expect(mapFilterChoices([])).toEqual({ years: [], countries: [], kinds: [], statuses: [] });
  });

  it("les pays d'une liste filtrée : visités ou confirmés seulement, première date des visites datées", () => {
    expect(countriesOfPins(PINS)).toEqual([
      { code: "MA", places: 2, firstVisitedOn: "2025-09-18" },
      { code: "PT", places: 1, firstVisitedOn: "2023-05-01" },
    ]);
    expect(countriesOfPins(filterPins(PINS, parseMapFilter({ statut: "confirmed" })))).toEqual([
      { code: "MA", places: 1, firstVisitedOn: null },
    ]);
  });

  it("l'adresse d'un filtre se relit à l'identique", () => {
    const f = parseMapFilter({ annee: "2025", pays: "MA", sorte: "nature", statut: ["visited", "confirmed"], vue: "globe" });
    const url = mapFilterQuery(f);
    expect(url).toBe("/voyages/carte?annee=2025&pays=MA&sorte=nature&statut=visited&statut=confirmed&vue=globe");
    const back = new URL(url, "https://sylas.example.test").searchParams;
    expect(
      parseMapFilter({
        annee: back.get("annee")!,
        pays: back.get("pays")!,
        sorte: back.get("sorte")!,
        statut: back.getAll("statut"),
        vue: back.get("vue")!,
      }),
    ).toEqual(f);
    expect(mapFilterQuery(parseMapFilter({}))).toBe("/voyages/carte");
  });
});
