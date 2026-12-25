import { describe, expect, it } from "vitest";
import {
  costPerDayCents,
  leftToSaveCents,
  readWishSort,
  savedPercent,
  sortWishes,
  whenLabel,
  wishHistory,
  wishTotals,
  type WishRow,
} from "@/domains/travel/wish-compare";

/** Souhaits de l'atlas, lot 14 : comparer sans rien deviner. Pur, sur des lieux fictifs. */
const wish = (name: string, extra: Partial<WishRow> = {}): WishRow => ({
  placeId: `id-${name}`,
  name,
  countryCode: null,
  priority: null,
  season: null,
  year: null,
  days: null,
  budgetCents: null,
  savedCents: null,
  activities: null,
  stage: "wish",
  wishedOn: "2026-12-25",
  plannedOn: null,
  trip: null,
  visitedOn: null,
  ...extra,
});
const names = (list: WishRow[]) => list.map((w) => w.name);

describe("souhaits : calculs", () => {
  it("le coût par jour demande un budget et une durée", () => {
    expect(costPerDayCents({ budgetCents: 100_000, days: 8 })).toBe(12_500);
    expect(costPerDayCents({ budgetCents: 100_000, days: null })).toBeNull();
    expect(costPerDayCents({ budgetCents: null, days: 8 })).toBeNull();
  });

  it("la part mise de côté ne dépasse pas 100 % et ne s'invente pas", () => {
    expect(savedPercent({ budgetCents: 200_000, savedCents: 50_000 })).toBe(25);
    expect(savedPercent({ budgetCents: 200_000, savedCents: 300_000 })).toBe(100);
    expect(savedPercent({ budgetCents: 200_000, savedCents: null })).toBeNull();
    expect(savedPercent({ budgetCents: null, savedCents: 10 })).toBeNull();
    expect(savedPercent({ budgetCents: 0, savedCents: 10 })).toBeNull();
  });

  it("le reste à mettre de côté n'est jamais négatif", () => {
    expect(leftToSaveCents({ budgetCents: 200_000, savedCents: 50_000 })).toBe(150_000);
    expect(leftToSaveCents({ budgetCents: 200_000, savedCents: null })).toBe(200_000);
    expect(leftToSaveCents({ budgetCents: 200_000, savedCents: 250_000 })).toBe(0);
    expect(leftToSaveCents({ budgetCents: null, savedCents: 5 })).toBeNull();
  });

  it("« quand » s'écrit avec ce qui est connu", () => {
    expect(whenLabel({ season: "summer", year: 2027 })).toBe("Été 2027");
    expect(whenLabel({ season: null, year: 2027 })).toBe("2027");
    expect(whenLabel({ season: "winter", year: null })).toBe("Hiver");
    expect(whenLabel({ season: null, year: null })).toBeNull();
  });
});

describe("souhaits : tri", () => {
  const list = [
    wish("Dune", { priority: 3, year: 2027, season: "spring", budgetCents: 90_000, days: 3 }),
    wish("Atoll", { priority: 1, year: 2028, budgetCents: 400_000, days: 20 }),
    wish("Brume"),
    wish("Cime", { priority: 1, year: 2027, season: "autumn", budgetCents: 150_000, days: 10 }),
  ];

  it("par priorité, puis par nom ; sans priorité en dernier", () => {
    expect(names(sortWishes(list, "priorite"))).toEqual(["Atoll", "Cime", "Dune", "Brume"]);
  });

  it("par moment : l'année, puis la saison dans l'année", () => {
    expect(names(sortWishes(list, "quand"))).toEqual(["Dune", "Cime", "Atoll", "Brume"]);
  });

  it("par budget et par coût par jour : une valeur absente ne vaut pas zéro", () => {
    expect(names(sortWishes(list, "budget"))).toEqual(["Dune", "Cime", "Atoll", "Brume"]);
    expect(names(sortWishes(list, "jour"))).toEqual(["Cime", "Atoll", "Dune", "Brume"]);
  });

  it("par nom, en français", () => {
    expect(names(sortWishes([wish("Zèbre"), wish("Écluse"), wish("eau")], "nom"))).toEqual(["eau", "Écluse", "Zèbre"]);
  });

  it("ne modifie pas la liste reçue, et lit le tri de l'adresse", () => {
    const before = names(list);
    sortWishes(list, "budget");
    expect(names(list)).toEqual(before);
    expect(readWishSort("budget")).toBe("budget");
    expect(readWishSort(["jour", "nom"])).toBe("jour");
    expect(readWishSort("n'importe quoi")).toBe("priorite");
    expect(readWishSort(undefined)).toBe("priorite");
  });
});

describe("souhaits : totaux et fil", () => {
  it("les totaux laissent de côté les souhaits réalisés et disent combien ont un budget", () => {
    const totals = wishTotals([
      wish("Atoll", { budgetCents: 400_000, savedCents: 100_000, days: 20 }),
      wish("Brume"),
      wish("Cime", { stage: "planned", budgetCents: 150_000, days: 10 }),
      wish("Dune", { stage: "done", budgetCents: 90_000, savedCents: 90_000, days: 3 }),
    ]);
    expect(totals).toEqual({ count: 3, withBudget: 2, budgetCents: 550_000, savedCents: 100_000, days: 30 });
  });

  it("le fil garde l'ordre et dit quand un jour manque", () => {
    expect(wishHistory(wish("Brume"))).toEqual([{ stage: "wish", on: "2026-12-25" }]);
    expect(
      wishHistory(
        wish("Cime", {
          stage: "done",
          plannedOn: "2027-01-10",
          trip: { id: "t", title: "Cime", startsOn: "2027-09-01" },
          visitedOn: "2027-09-01",
        }),
      ),
    ).toEqual([
      { stage: "wish", on: "2026-12-25" },
      { stage: "planned", on: "2027-01-10" },
      { stage: "done", on: "2027-09-01" },
    ]);
    // Une épingle importée comme souhait puis visitée, sans voyage né du souhait : pas d'étape « voyage prévu ».
    expect(wishHistory(wish("Dune", { stage: "done", wishedOn: null, visitedOn: null }))).toEqual([
      { stage: "wish", on: null },
      { stage: "done", on: null },
    ]);
  });
});
