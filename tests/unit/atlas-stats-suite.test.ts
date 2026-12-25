import { describe, expect, it } from "vitest";
import { CAPITALS, MEDITERRANEAN } from "@/domains/travel/capitals";
import { COUNTRY_CODES, isCountryCode } from "@/domains/travel/countries";
import { normName } from "@/domains/travel/names";
import {
  computeAtlasStats,
  periodOfYears,
  type AtlasFacts,
  type AtlasPlace,
  type AtlasStats,
  type StatsExtras,
} from "@/domains/travel/stats";

/** Statistiques de l'atlas, lot 12 : capitales, Méditerranée, dépenses, photos. Pur, sur des voyages fictifs. */
const place = (id: string, name: string, countryCode: string, extra: Partial<AtlasPlace> = {}): AtlasPlace => ({
  id,
  name,
  kind: "city",
  countryCode,
  latitude: 1,
  longitude: 1,
  firstVisitedOn: null,
  lastVisitedOn: null,
  presence: null,
  distanceFromHomeM: null,
  ...extra,
});
const TODAY = "2026-12-25";
const FACTS: AtlasFacts = {
  places: [
    place("a", "Lisbonne", "PT", { firstVisitedOn: "2025-03-01", lastVisitedOn: "2025-03-04" }),
    place("b", "ROMA", "IT", { presence: "confirmed" }),
    place("c", "Bruxelles", "FR", { presence: "confirmed" }),
    place("d", "Vieux quartier d'Athènes", "GR", { presence: "confirmed" }),
    place("e", "Le Cap", "ZA", { firstVisitedOn: "2024-06-01", lastVisitedOn: "2024-06-10" }),
    place("f", "Pretoria", "ZA", { firstVisitedOn: "2024-06-10", lastVisitedOn: "2024-06-12" }),
    place("g", "Madrid", "ES", { presence: "to_confirm" }),
    place("h", "Tunis", "TN", { presence: "wishlist" }),
  ],
  trips: [
    {
      id: "t1",
      title: "Escale fictive",
      startsOn: "2025-03-01",
      endsOn: "2025-03-04",
      stops: [{ placeId: "a", arriveOn: null, leaveOn: null }],
    },
    {
      id: "t2",
      title: "Grand sud fictif",
      startsOn: "2024-06-01",
      endsOn: "2024-06-12",
      stops: [
        { placeId: "e", arriveOn: "2024-06-01", leaveOn: "2024-06-10" },
        { placeId: "f", arriveOn: "2024-06-10", leaveOn: "2024-06-12" },
      ],
    },
    { id: "t3", title: "Sans dépense", startsOn: "2023-01-05", endsOn: "2023-01-06", stops: [] },
  ],
};
const figure = (stats: AtlasStats, id: string) => stats.sections.flatMap((s) => s.figures).find((f) => f.id === id)!;
const stats = (extras?: StatsExtras, period?: ReturnType<typeof periodOfYears>) =>
  computeAtlasStats(FACTS, { today: TODAY, extras, period });

describe("référentiels", () => {
  it("capitales : des codes connus, triés, un nom au moins, sans doublon dans un pays", () => {
    const codes = Object.keys(CAPITALS);
    expect(codes.filter((c) => !isCountryCode(c))).toEqual([]);
    expect(codes).toEqual([...codes].sort());
    expect(codes).toHaveLength(197);
    for (const code of codes) {
      const names = CAPITALS[code]!.map(normName);
      expect(names.every(Boolean), code).toBe(true);
    }
    // Les États sans ligne sont tous des territoires : aucun membre des Nations unies n'est oublié.
    expect(COUNTRY_CODES.filter((c) => !CAPITALS[c])).toHaveLength(COUNTRY_CODES.length - 197);
    expect(["FR", "BE", "MA", "TR", "US", "JP", "ZA", "XK"].every((c) => CAPITALS[c])).toBe(true);
    expect(["GL", "GP", "HK", "GI"].some((c) => CAPITALS[c])).toBe(false);
  });

  it("Méditerranée : 22 États riverains, sans doublon, tous connus", () => {
    expect(MEDITERRANEAN).toHaveLength(22);
    expect(new Set(MEDITERRANEAN).size).toBe(22);
    expect(MEDITERRANEAN.filter((c) => !isCountryCode(c))).toEqual([]);
    expect(MEDITERRANEAN).toEqual(expect.arrayContaining(["ES", "FR", "IT", "GR", "TR", "MA", "TN", "EG", "MT", "CY"]));
    for (const inland of ["PT", "BE", "CH", "JO", "BG", "RS"]) expect(MEDITERRANEAN).not.toContain(inland);
  });
});

describe("capitales et Méditerranée", () => {
  it("une capitale se reconnaît à son nom, sans accents ni majuscules, dans le bon pays", () => {
    const capitals = figure(stats(), "capitals");
    // Lisbonne, Rome (« ROMA »), et l'Afrique du Sud une seule fois pour ses deux capitales visitées.
    expect(capitals).toMatchObject({ value: 3, text: "3 / 197 (1,5 %)", nature: "estimate" });
    expect(capitals.items.map((i) => i.label)).toEqual(["Le Cap", "Lisbonne", "Pretoria", "ROMA"]);
    expect(capitals.method).toContain("Reconnu au nom seulement");
  });

  it("pas reconnu : le nom d'une capitale dans un autre pays, un quartier, un lieu à confirmer, un souhait", () => {
    const labels = figure(stats(), "capitals").items.map((i) => i.label);
    for (const name of ["Bruxelles", "Vieux quartier d'Athènes", "Madrid", "Tunis"]) expect(labels).not.toContain(name);
  });

  it("dans une période, seules les visites datées comptent", () => {
    const in2025 = stats(undefined, periodOfYears(2025, 2025));
    expect(figure(in2025, "capitals").items.map((i) => i.label)).toEqual(["Lisbonne"]);
    expect(figure(in2025, "mediterranean")).toMatchObject({ value: 0, text: "0 / 22 (0 %)" });
  });

  it("pays méditerranéens : visités seulement, ni à confirmer ni souhaités", () => {
    const med = figure(stats(), "mediterranean");
    // France, Grèce, Italie (confirmés sans date) ; pas l'Espagne (à confirmer), pas la Tunisie (souhait), pas le Portugal.
    expect(med).toMatchObject({ value: 3, text: "3 / 22 (13,6 %)", nature: "exact" });
    expect(med.items.map((i) => i.id).sort()).toEqual(["FR", "GR", "IT"]);
  });
});

describe("dépenses et photos", () => {
  const photos = { t1: { total: 40, favorites: 3 }, t2: { total: 1, favorites: 0 } };

  it("non lues, ou Finances éteint : indisponible, avec la raison", () => {
    expect(figure(stats(), "budget")).toMatchObject({ value: null, nature: "unavailable" });
    expect(figure(stats({ money: null, photos: {} }), "budget").method).toContain("Finances est éteint");
    expect(figure(stats({ money: {}, photos: {} }), "budget").method).toContain("Aucune dépense n'est rattachée");
    expect(figure(stats({ money: {}, photos: {} }), "memories")).toMatchObject({ value: null, nature: "unavailable" });
  });

  it("total, moyenne par jour (départ et retour compris), et ce qui n'est pas compté", () => {
    const money = {
      t1: { spentCents: 40_000, budgetCents: 50_000, currency: "EUR" },
      t2: { spentCents: 120_000, budgetCents: null, currency: "EUR" },
      t3: { spentCents: 0, budgetCents: null, currency: "EUR" },
    };
    const budget = figure(stats({ money, photos }), "budget");
    // 400 € sur 4 jours, 1 200 € sur 12 jours : 1 600 € sur 16 jours, 100 € par jour.
    expect(budget.value).toBe(1600);
    expect(budget.text.replace(/\s/g, " ")).toBe("1 600 € · 100 € par jour");
    expect(budget.method).toContain("sur 2 voyages");
    expect(budget.method).toContain("1 voyage sans dépense rattachée n'est pas compté");
    const items = budget.items.map((i) => `${i.label} : ${i.detail!.replace(/\s/g, " ")}`);
    expect(items).toContain("Escale fictive : 400 € · 100 € par jour · prévu 500 €");
    expect(items).toContain("Grand sud fictif : 1 200 € · 100 € par jour");
  });

  it("les dépenses sont toujours en euros ; un budget dans une autre monnaie est converti au taux noté, ou dit « sans taux »", () => {
    const money = {
      t1: { spentCents: 40_000, budgetCents: 500_000, currency: "MAD", rate: 0.0925 },
      t2: { spentCents: 120_000, budgetCents: 2_000_000, currency: "ZAR" },
    };
    const budget = figure(stats({ money, photos: {} }), "budget");
    // Les deux voyages s'additionnent : la monnaie du budget ne change pas celle des dépenses.
    expect(budget.value).toBe(1600);
    expect(budget.method).toContain("en euros (celles du compte)");
    expect(budget.method).toContain("1 budget dans une autre monnaie n'a pas de taux noté : il n'est pas converti");
    const detail = (label: string) => budget.items.find((i) => i.label === label)!.detail!.replace(/\s/g, " ");
    expect(detail("Escale fictive")).toBe("400 € · 100 € par jour · prévu 5 000 MAD (≈ 463 €)");
    expect(detail("Grand sud fictif")).toBe("1 200 € · 100 € par jour · prévu 20 000 ZAR, sans taux");
  });

  it("une dépense reliée à deux voyages ne compte qu'une fois dans le total, et la méthode le dit", () => {
    const money = {
      t1: {
        spentCents: 40_000,
        budgetCents: null,
        currency: "EUR",
        parts: [
          { id: "a", cents: 30_000 },
          { id: "b", cents: 10_000 },
        ],
      },
      t2: {
        spentCents: 120_000,
        budgetCents: null,
        currency: "EUR",
        parts: [
          { id: "b", cents: 10_000 },
          { id: "c", cents: 110_000 },
        ],
      },
    };
    const budget = figure(stats({ money, photos: {} }), "budget");
    expect(budget.value).toBe(1500);
    expect(budget.method).toContain("1 dépense reliée à deux voyages compte une seule fois dans le total");
    // Chaque voyage garde son propre montant.
    expect(budget.items.map((i) => i.detail!.replace(/\s/g, " ").split(" · ")[0]).sort()).toEqual(["1 200 €", "400 €"]);
  });

  it("un remboursement relié se déduit, jusqu'à annuler la dépense", () => {
    const money = {
      t1: {
        spentCents: 25_000,
        budgetCents: null,
        currency: "EUR",
        parts: [
          { id: "a", cents: 40_000 },
          { id: "r", cents: -15_000 },
        ],
      },
    };
    const budget = figure(stats({ money, photos: {} }), "budget");
    expect(budget.value).toBe(250);
    expect(budget.method).toContain("Un remboursement relié se déduit");
  });

  it("sport en voyage : additionne par les dates, une séance commune à deux voyages compte une fois, et c'est une estimation", () => {
    const part = (id: string, day: string, km: number, minutes: number) => ({
      id,
      day,
      durationSeconds: minutes * 60,
      distanceM: km * 1000,
      elevationGainM: null,
    });
    const sport = {
      t1: [part("a", "2024-06-02", 10, 60), part("b", "2024-06-03", 5, 30)],
      t2: [part("b", "2024-06-03", 5, 30), part("c", "2025-02-02", 0, 45)],
    };
    const figureSport = figure(stats({ money: null, photos: {}, sport }), "sport");
    expect(figureSport).toMatchObject({ value: 3, nature: "estimate" });
    expect(figureSport.text.replace(/\s/g, " ")).toBe("3 séances sur 3 jours · 2 h 15 · 15,0 km");
    expect(figureSport.method).toContain("Rapprochées par les dates seulement");
    expect(figureSport.items).toHaveLength(2);
  });

  it("sport : module éteint, pas lu, ou aucune séance — indisponible, avec la raison", () => {
    expect(figure(stats({ money: null, photos: {}, sport: null }), "sport")).toMatchObject({
      nature: "unavailable",
      method: expect.stringContaining("Module Sport éteint"),
    });
    expect(figure(stats({ money: null, photos: {} }), "sport")).toMatchObject({
      nature: "unavailable",
      method: expect.stringContaining("pas été lu"),
    });
    expect(figure(stats({ money: null, photos: {}, sport: {} }), "sport")).toMatchObject({
      nature: "unavailable",
      method: expect.stringContaining("Aucune séance"),
    });
  });

  it("dans une période, seuls ses voyages", () => {
    const money = {
      t1: { spentCents: 40_000, budgetCents: null, currency: "EUR" },
      t2: { spentCents: 120_000, budgetCents: null, currency: "EUR" },
    };
    const in2024 = stats({ money, photos }, periodOfYears(2024, 2024));
    expect(figure(in2024, "budget").value).toBe(1200);
    expect(figure(in2024, "memories")).toMatchObject({ value: 1, text: "1 photo, dont 0 favorite" });
  });

  it("photos : total, favorites, voyage par voyage", () => {
    const memories = figure(stats({ money: null, photos }), "memories");
    expect(memories).toMatchObject({ value: 41, text: "41 photos, dont 3 favorites", nature: "exact" });
    expect(memories.method).toContain("sur 2 voyages parmi 3");
    // Du plus ancien voyage au plus récent ; le voyage sans photo n'apparaît pas.
    expect(memories.items.map((i) => `${i.label} : ${i.detail}`)).toEqual([
      "Grand sud fictif : 1 photo",
      "Escale fictive : 40 photos, 3 favorites",
    ]);
  });
});
