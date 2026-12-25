import { describe, expect, it } from "vitest";
import { budgetInEuroCents, budgetShare, distinctSpending, formatBudget, formatMoney, formatRate, needsRate } from "@/domains/travel/money";

/** Euros et autres monnaies d'un voyage : le budget se convertit au taux noté, jamais autrement. Pur. */
const plain = (text: string | null) => text?.replace(/\s/g, " ") ?? null;

describe("budget d'un voyage en euros", () => {
  it("un budget en euros vaut lui-même, avec ou sans taux", () => {
    expect(budgetInEuroCents({ cents: 80_000, currency: "EUR", rate: null })).toBe(80_000);
    expect(budgetInEuroCents({ cents: 80_000, currency: "EUR", rate: 2 })).toBe(80_000);
    expect(needsRate({ cents: 80_000, currency: "EUR", rate: null })).toBe(false);
  });

  it("dans une autre monnaie : converti au taux noté, arrondi au centime", () => {
    expect(budgetInEuroCents({ cents: 500_000, currency: "MAD", rate: 0.0925 })).toBe(46_250);
    expect(budgetInEuroCents({ cents: 10_000_000, currency: "JPY", rate: 0.006134 })).toBe(61_340);
    expect(budgetInEuroCents({ cents: 333, currency: "USD", rate: 0.915 })).toBe(305);
  });

  it("sans taux : pas de conversion, et on le sait", () => {
    expect(budgetInEuroCents({ cents: 500_000, currency: "MAD", rate: null })).toBeNull();
    expect(needsRate({ cents: 500_000, currency: "MAD", rate: null })).toBe(true);
    expect(needsRate({ cents: null, currency: "MAD", rate: null })).toBe(false);
    expect(budgetInEuroCents({ cents: null, currency: "MAD", rate: 0.09 })).toBeNull();
  });
});

describe("part du budget dépensée", () => {
  it("se calcule en euros des deux côtés", () => {
    // 5 000 MAD à 0,0925 = 462,50 € ; 231,25 € dépensés : la moitié.
    expect(budgetShare(23_125, { cents: 500_000, currency: "MAD", rate: 0.0925 })).toBe(50);
    expect(budgetShare(40_000, { cents: 80_000, currency: "EUR", rate: null })).toBe(50);
  });

  it("plafonnée à 100, jamais négative (remboursements), nulle sans budget comparable", () => {
    expect(budgetShare(200_000, { cents: 80_000, currency: "EUR", rate: null })).toBe(100);
    expect(budgetShare(-5_000, { cents: 80_000, currency: "EUR", rate: null })).toBe(0);
    expect(budgetShare(10_000, { cents: 500_000, currency: "MAD", rate: null })).toBeNull();
    expect(budgetShare(10_000, { cents: null, currency: "EUR", rate: null })).toBeNull();
    expect(budgetShare(10_000, { cents: 0, currency: "EUR", rate: null })).toBeNull();
  });
});

describe("écriture des montants", () => {
  it("montant, monnaie, taux", () => {
    expect(plain(formatMoney(46_250, "EUR"))).toBe("463 €");
    expect(plain(formatMoney(46_250, "EUR", { cents: true }))).toBe("462,50 €");
    expect(plain(formatMoney(500_000, "MAD"))).toBe("5 000 MAD");
    expect(plain(formatMoney(-1_500, "EUR"))).toBe("−15 €");
    expect(plain(formatRate("MAD", 0.0925))).toBe("1 MAD = 0,0925 €");
    expect(plain(formatRate("JPY", 0.00613412))).toBe("1 JPY = 0,00613412 €");
  });

  it("le budget s'écrit dans sa monnaie, avec sa conversion ou « sans taux »", () => {
    expect(plain(formatBudget({ cents: 80_000, currency: "EUR", rate: null }))).toBe("800 €");
    expect(plain(formatBudget({ cents: 500_000, currency: "MAD", rate: 0.0925 }))).toBe("5 000 MAD (≈ 463 €)");
    expect(plain(formatBudget({ cents: 500_000, currency: "MAD", rate: null }))).toBe("5 000 MAD, sans taux");
    expect(formatBudget({ cents: null, currency: "MAD", rate: 0.09 })).toBeNull();
  });
});

describe("total de plusieurs voyages", () => {
  it("une dépense reliée à deux voyages ne compte qu'une fois", () => {
    expect(
      distinctSpending([
        [
          { id: "a", cents: 30_000 },
          { id: "b", cents: 10_000 },
        ],
        [
          { id: "b", cents: 10_000 },
          { id: "c", cents: 5_000 },
        ],
        [{ id: "b", cents: 10_000 }],
      ]),
    ).toEqual({ cents: 45_000, shared: 2 });
  });

  it("les remboursements (montants négatifs) se déduisent ; rien : zéro", () => {
    expect(
      distinctSpending([
        [
          { id: "a", cents: 40_000 },
          { id: "r", cents: -15_000 },
        ],
      ]),
    ).toEqual({ cents: 25_000, shared: 0 });
    expect(distinctSpending([])).toEqual({ cents: 0, shared: 0 });
  });
});
