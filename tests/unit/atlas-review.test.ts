import { describe, expect, it } from "vitest";
import { EMPTY_NETWORK, groupNetwork, locateText, networkStats, type NetworkLink, type TravelNetwork } from "@/domains/travel/network";
import type { AtlasFacts, AtlasPlace } from "@/domains/travel/stats";
import { buildYearReview, pickReviewCover, type CoverCandidate, type ReviewInput } from "@/domains/travel/year-review";

/** Réseau international et bilan annuel de l'atlas : purs, sur des personnes et des lieux fictifs. */
const place = (id: string, name: string, countryCode: string, extra: Partial<AtlasPlace> = {}): AtlasPlace => ({
  id,
  name,
  kind: "city",
  countryCode,
  latitude: 36,
  longitude: 10,
  firstVisitedOn: null,
  lastVisitedOn: null,
  presence: null,
  distanceFromHomeM: null,
  ...extra,
});
const link = (
  kind: NetworkLink["kind"],
  personId: string,
  countryCode: string,
  city: string | null,
  extra: Partial<NetworkLink> = {},
): NetworkLink => ({
  kind,
  personId,
  name: `Personne ${personId}`,
  countryCode,
  city,
  date: null,
  approximate: false,
  detail: "détail",
  tripId: null,
  ...extra,
});
const NETWORK: TravelNetwork = {
  enabled: true,
  links: [
    // Ada : deux cercles, rencontrée à Tunisville, domiciliée à Bruxelleville, et du voyage.
    link("residence", "ada", "BE", "Bruxelleville"),
    link("encounter", "ada", "TN", "Tunisville", { date: "2025-09-16" }),
    link("trip", "ada", "TN", "Tunisville", { date: "2025-09-15", tripId: "t1", detail: "Cap au sud" }),
    link("trip", "ada", "TN", "Sudville", { date: "2025-09-18", tripId: "t1", detail: "Cap au sud" }),
    link("residence", "bob", "TN", null),
    link("encounter", "cy", "TN", "Tunisville", { date: "2024-03-02", approximate: true }),
  ],
  groupsOf: { ada: ["famille", "scouts"], bob: ["scouts"] },
  groups: [
    { key: "famille", label: "Famille" },
    { key: "scouts", label: "Scouts" },
  ],
  unplacedEncounters: 1,
  trips: [{ id: "t1", title: "Cap au sud", startsOn: "2025-09-15", companions: ["ada"] }],
};
const FACTS: AtlasFacts = {
  places: [
    place("p1", "Tunisville", "TN", { firstVisitedOn: "2025-09-15", lastVisitedOn: "2025-09-18" }),
    place("p2", "Sudville", "TN", { firstVisitedOn: "2025-09-18", lastVisitedOn: "2025-09-26" }),
    place("p3", "Bruxelleville", "BE", { presence: "confirmed" }),
    place("p4", "Rêveville", "JP", { presence: "wishlist" }),
  ],
  trips: [
    {
      id: "t1",
      title: "Cap au sud",
      startsOn: "2025-09-15",
      endsOn: "2025-09-26",
      stops: [
        { placeId: "p1", arriveOn: "2025-09-15", leaveOn: "2025-09-18" },
        { placeId: "p2", arriveOn: "2025-09-18", leaveOn: "2025-09-26" },
      ],
    },
  ],
};
const input = (extra: Partial<ReviewInput> = {}): ReviewInput => ({
  year: 2025,
  today: "2026-12-24",
  facts: FACTS,
  network: NETWORK,
  photos: {},
  money: null,
  custom: null,
  ...extra,
});
const ids = (review: ReturnType<typeof buildYearReview>) => review.sequences.map((s) => s.id);

describe("réseau international", () => {
  it("situe un lieu écrit seulement s'il nomme un lieu connu ou un pays, sans choisir entre deux homonymes", () => {
    const places = [
      { name: "Tunisville", city: "Tunisville", countryCode: "TN" },
      { name: "Valdor", city: null, countryCode: "BE" },
      { name: "Valdor", city: null, countryCode: "FR" },
    ];
    expect(locateText("Tunisville", places)).toEqual({ countryCode: "TN", city: "Tunisville" });
    expect(locateText("Café du port, Tunisville", places)).toEqual({ countryCode: "TN", city: "Tunisville" });
    expect(locateText("Tunisie", places)).toEqual({ countryCode: "TN", city: null });
    expect(locateText("Valdor", places)).toBeNull();
    expect(locateText("Valdor, France", places)).toEqual({ countryCode: "FR", city: "Valdor" });
    expect(locateText("chez un ami", places)).toBeNull();
  });

  it("compte une personne une seule fois, garde ses liens distincts, et filtre par lien, cercle, pays ou personne", () => {
    const all = groupNetwork(NETWORK);
    expect(all.people).toBe(3);
    expect(all.countries.map((c) => [c.code, c.people])).toEqual([
      ["TN", 3],
      ["BE", 1],
    ]);
    const tunisville = all.countries[0]!.cities.find((c) => c.name === "Tunisville")!;
    // Ada y est rencontrée ET en voyage : une personne, deux liens. Elle habite ailleurs.
    expect(tunisville.people.find((p) => p.id === "ada")!.links.map((l) => l.kind)).toEqual(["encounter", "trip"]);
    expect(all.countries[1]!.cities[0]!.people[0]).toMatchObject({ id: "ada" });
    // Sans ville : au niveau du pays.
    expect(all.countries[0]!.cities.some((c) => c.name === null && c.people[0]!.id === "bob")).toBe(true);

    expect(groupNetwork(NETWORK, { kinds: ["residence"] }).people).toBe(2);
    expect(groupNetwork(NETWORK, { group: "famille" }).people).toBe(1);
    expect(groupNetwork(NETWORK, { group: "scouts" }).people).toBe(2);
    expect(groupNetwork(NETWORK, { countryCode: "BE" }).countries).toHaveLength(1);
    expect(groupNetwork(NETWORK, { personId: "ada" }).links).toBe(4);
    expect(groupNetwork(EMPTY_NETWORK)).toEqual({ countries: [], people: 0, links: 0 });
  });

  it("chiffre les pays avec contacts, les rencontres par pays et les compagnons", () => {
    expect(networkStats(NETWORK)).toEqual({
      countriesWithContacts: 2,
      encountersByCountry: [{ code: "TN", count: 2 }],
      companions: [{ id: "ada", name: "Personne ada", trips: 1 }],
      sharedTrips: 1,
      sharedCountries: ["TN"],
    });
  });
});

describe("mon année en voyages", () => {
  it("raconte l'année avec les seuls faits datés, et dit qu'elle est partielle", () => {
    const review = buildYearReview(input());
    expect(review.title).toBe("Mon année 2025 en voyages");
    expect(ids(review)).toEqual(["ouverture", "decouvertes", "parcours", "moments", "rencontres", "conclusion"]);
    expect(review.sequences.map((s) => s.number)).toEqual(["01", "02", "03", "04", "05", "06"]);
    const text = (id: string) => review.sequences.find((s) => s.id === id)!.lines.join(" ");
    expect(text("ouverture")).toContain("1 voyage, 1 pays, 2 lieux, 11 nuits");
    expect(text("ouverture")).toContain("Historique partiel");
    expect(text("decouvertes")).toContain("Première visite documentée de 1 pays : Tunisie");
    // Le lieu confirmé sans date n'entre pas dans 2025 : il est dit à part.
    expect(text("decouvertes")).toContain("1 lieu confirmé sans date");
    expect(review.sequences.find((s) => s.id === "decouvertes")!.items.map((i) => i.label)).toEqual(["Tunisville", "Sudville"]);
    expect(text("parcours")).toContain("estimées");
    expect(text("moments")).toContain("Sans photographie");
    expect(text("moments")).toContain("Sudville, 8 nuits");
    expect(review.sequences.find((s) => s.id === "rencontres")!.items.map((i) => i.label)).toEqual(["Personne ada"]);
    expect(text("conclusion")).toContain("Souhaits à venir : Rêveville");
    expect(review.missing.map((m) => m.id)).toEqual(["budget"]);
  });

  it("expurge la version partageable : ni nom, ni budget, ni lien", () => {
    const money = [{ tripId: "t1", title: "Cap au sud", spentCents: 123_400, budgetCents: 150_000, currency: "EUR" }];
    const mine = buildYearReview(input({ money }));
    expect(ids(mine)).toContain("budget");
    expect(mine.sequences.find((s) => s.id === "budget")!.lines[0]).toMatch(/1\s234\s€/);
    const shared = buildYearReview(input({ money }), { shared: true });
    expect(ids(shared)).not.toContain("budget");
    expect(JSON.stringify(shared)).not.toContain("Personne ada");
    expect(shared.sequences.find((s) => s.id === "rencontres")!.items).toEqual([{ label: "Tunisie", detail: "1 personne" }]);
    expect(shared.sequences.flatMap((s) => s.items).some((i) => i.href)).toBe(false);
  });

  it("budget : dépenses en euros comptées une fois, budgets convertis au taux noté, les autres dits « sans taux »", () => {
    const money = [
      {
        tripId: "t1",
        title: "Cap au sud",
        spentCents: 40_000,
        budgetCents: 500_000,
        currency: "MAD",
        rate: 0.0925,
        parts: [{ id: "a", cents: 40_000 }],
      },
      {
        tripId: "t2",
        title: "Cap au nord",
        spentCents: 50_000,
        budgetCents: 2_000_000,
        currency: "ZAR",
        parts: [
          { id: "a", cents: 40_000 },
          { id: "b", cents: 10_000 },
        ],
      },
      { tripId: "t3", title: "Cap à l'est", spentCents: 0, budgetCents: 30_000, currency: "EUR" },
    ];
    const budget = buildYearReview(input({ money })).sequences.find((s) => s.id === "budget")!;
    const lines = budget.lines.map((l) => l.replace(/\s/g, " "));
    // 400 € + 500 €, dont 400 € reliés aux deux voyages : 500 €.
    expect(lines[0]).toContain("en euros) : 500 €.");
    expect(lines[0]).toContain("1 dépense reliée à deux voyages : comptée une fois.");
    // 5 000 MAD à 0,0925 = 462,50 € ; plus 300 € : 763 € (arrondi) ; le budget en rands n'a pas de taux.
    expect(lines[1]).toBe("Prévu pour 2 voyages : 763 €. 1 budget dans une autre monnaie, sans taux noté : non compté.");
    expect(budget.items.map((i) => i.detail!.replace(/\s/g, " "))).toEqual([
      "400 € sur 5 000 MAD (≈ 463 €) prévus",
      "500 € sur 20 000 ZAR, sans taux prévus",
      "0 € sur 300 € prévus",
    ]);
  });

  it("parcours : le sport pendant les voyages s'écrit quand il y en a, voyage par voyage", () => {
    const base = buildYearReview(input()).sequences.find((s) => s.id === "parcours")!;
    expect(base.lines.join(" ")).not.toContain("Sport");
    const tripId = base.items[0]!.href!.split("/").pop()!;
    const sport = { [tripId]: [{ id: "a", day: "2025-06-02", durationSeconds: 5400, distanceM: 12_400, elevationGainM: 350 }] };
    const withSport = buildYearReview(input({ sport })).sequences.find((s) => s.id === "parcours")!;
    expect(withSport.lines.at(-1)!.replace(/\s/g, " ")).toBe(
      "Sport pendant les voyages : 1 séance sur 1 jour · 1 h 30 · 12,4 km · 350 m de dénivelé (séances rapprochées par les dates, pas par le lieu).",
    );
    expect(withSport.items[0]!.detail!.replace(/\s/g, " ")).toContain("sport : 1 séance sur 1 jour · 1 h 30 · 12,4 km · 350 m de dénivelé");
    // Module éteint ou version partageable : rien.
    expect(buildYearReview(input({ sport: null })).sequences.find((s) => s.id === "parcours")!.lines).toEqual(base.lines);
  });

  it("couverture : le choix d'Alex, sinon le voyage aux favorites les plus nombreuses ; jamais dans la version à partager", () => {
    const candidate = (tripId: string, extra: Partial<CoverCandidate> = {}): CoverCandidate => ({
      tripId,
      title: `Voyage ${tripId}`,
      assetId: `00000000-0000-4000-8000-00000000000${tripId}`,
      startsOn: "2025-06-01",
      days: 5,
      photos: 10,
      favorites: 0,
      ...extra,
    });
    const covers = [candidate("1", { photos: 40 }), candidate("2", { favorites: 3 }), candidate("3", { favorites: 3, photos: 20 })];
    const custom = { order: [], hidden: [], title: null, conclusion: null };

    // Automatique : plus de favorites, puis plus de photos.
    expect(pickReviewCover(covers, null)).toMatchObject({ tripId: "3", chosen: false });
    // À égalité partout : le plus long, puis le premier de l'année.
    expect(pickReviewCover([candidate("1"), candidate("2", { days: 9 })], null)).toMatchObject({ tripId: "2" });
    expect(pickReviewCover([candidate("1"), candidate("2", { startsOn: "2025-02-01" })], null)).toMatchObject({ tripId: "2" });
    // Le choix d'Alex l'emporte ; un voyage qui n'est plus candidat rend le choix automatique.
    expect(pickReviewCover(covers, { ...custom, coverTripId: "1" })).toMatchObject({ tripId: "1", chosen: true });
    expect(pickReviewCover(covers, { ...custom, coverTripId: "9" })).toMatchObject({ tripId: "3", chosen: false });
    // « Aucune » et « rien à montrer ».
    expect(pickReviewCover(covers, { ...custom, coverHidden: true, coverTripId: "1" })).toBeNull();
    expect(pickReviewCover([], null)).toBeNull();

    expect(buildYearReview(input({ covers })).cover).toMatchObject({ tripId: "3", title: "Voyage 3" });
    expect(buildYearReview(input()).cover).toBeNull();
    const shared = buildYearReview(input({ covers }), { shared: true });
    expect(shared.cover).toBeNull();
    expect(JSON.stringify(shared)).not.toContain("00000000-0000-4000-8000");
  });

  it("garde les choix d'Alex après recalcul, et se passe du carnet et des voyages", () => {
    const custom = { order: ["conclusion", "parcours"], hidden: ["moments"], title: "Le sud", conclusion: "À refaire." };
    const review = buildYearReview(input({ custom }));
    expect(review.title).toBe("Le sud");
    expect(ids(review)).toEqual(["conclusion", "parcours", "ouverture", "decouvertes", "rencontres"]);
    expect(review.hidden).toEqual(["moments"]);
    expect(review.sequences[0]!.lines.at(-1)).toBe("À refaire.");

    const alone = buildYearReview(input({ network: EMPTY_NETWORK }));
    expect(ids(alone)).not.toContain("rencontres");
    expect(alone.missing.find((m) => m.id === "rencontres")!.reason).toContain("Contacts");

    const empty = buildYearReview(input({ year: 2019 }));
    expect(ids(empty)).toEqual(["ouverture", "conclusion"]);
    expect(empty.partial).toBe(true);
    expect(empty.sequences[0]!.lines[0]).toBe("Rien de daté en 2019 pour l'instant.");
  });
});
