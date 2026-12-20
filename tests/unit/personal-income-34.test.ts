import { describe, expect, it } from "vitest";
import { payoutYears, payoutsOfYear, receiptGap } from "@/domains/business/format";
import {
  paramId,
  paramOn,
  paramsOf,
  TAX_PARAM_KEYS,
  TAX_PARAMS,
  TAX_NOTES,
  validationKey,
  validationOf,
} from "@/domains/business/tax-notes";
import { payoutPatchSchema } from "@/domains/business/personal-income";
import { payoutSchema } from "@/domains/business/business";
import { buildPayouts } from "@/server/project-payouts";
import type { PersonalIncome } from "@/domains/business/personal-income";

/** Plan unique 34 : ce que Prêt verse à Alex — calculs purs et repères. Données FICTIVES. */

describe("brut, retenu et net", () => {
  const payouts = [
    { kind: "royalties" as const, paidOn: "2026-03-12", grossEur: 3000, withholdingRate: 0.15 },
    { kind: "dividend" as const, paidOn: "2026-06-20", grossEur: 1000, withholdingRate: null },
    { kind: "royalties" as const, paidOn: "2025-11-10", grossEur: 1000.01, withholdingRate: 0.15 },
  ];
  it("un précompte inconnu rend le net inconnu, sans fausser le brut ni le retenu connu", () => {
    const y = payoutsOfYear(payouts, 2026);
    expect(y).toMatchObject({ grossEur: 4000, withheldEur: 450, netEur: null, unknown: 1, count: 2 });
    expect(y.byKind.royalties).toEqual({ grossEur: 3000, withheldEur: 450, netEur: 2550, count: 1, unknown: 0 });
    expect(y.byKind.dividend).toEqual({ grossEur: 1000, withheldEur: 0, netEur: null, count: 1, unknown: 1 });
  });
  it("exercice précédent : ses seuls versements, arrondis au centime", () => {
    expect(payoutsOfYear(payouts, 2025)).toMatchObject({ grossEur: 1000.01, withheldEur: 150, netEur: 850.01 });
    expect(payoutsOfYear(payouts, 2024)).toMatchObject({ grossEur: 0, netEur: 0, count: 0 });
    expect(payoutYears(payouts)).toEqual([2026, 2025]);
  });
  it("écart entre la rentrée rapprochée et le net attendu", () => {
    expect(receiptGap({ grossEur: 3000, withholdingRate: 0.15 }, 2550)).toBe(0);
    expect(receiptGap({ grossEur: 3000, withholdingRate: 0.15 }, 2500)).toBe(-50);
    expect(receiptGap({ grossEur: 3000, withholdingRate: null }, 2550)).toBeNull();
  });
  it("un précompte vide est « pas encore connu », jamais zéro ; la correction ne réinvente rien", () => {
    const base = { contextId: "pret", kind: "dividend", paidOn: "2026-06-20", grossEur: 1000 };
    expect(payoutSchema.parse({ ...base, withholdingRate: null }).withholdingRate).toBeNull();
    expect(() => payoutSchema.parse({ ...base, withholdingRate: 1.5 })).toThrow();
    expect(payoutPatchSchema.parse({ withholdingRate: 0.3 })).toEqual({ withholdingRate: 0.3 });
    expect(() => payoutPatchSchema.parse({})).toThrow();
  });
});

describe("repères fiscaux", () => {
  it("chaque valeur est datée et sourcée, et sa clé de validation tient dans la base", () => {
    expect(TAX_PARAMS.length).toBeGreaterThan(0);
    for (const p of TAX_PARAMS) {
      expect(TAX_PARAM_KEYS).toContain(p.key);
      expect(p.sources.length).toBeGreaterThan(0);
      for (const s of p.sources) expect(s.url).toMatch(/^https:\/\//);
      expect(p.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(validationKey(p)).toMatch(/^[a-z0-9_.]{1,60}$/);
      if (p.from) expect(p.from.startsWith(`${p.incomeYear}-`)).toBe(true);
    }
    expect(new Set(TAX_PARAMS.map(paramId)).size).toBe(TAX_PARAMS.length);
    for (const n of TAX_NOTES) for (const s of n.sources) expect(s.url).toMatch(/^https:\/\//);
  });
  it("un taux qui change en cours d'année s'applique à sa période", () => {
    expect(paramOn("dividend.vvprbis", "2026-06-30")?.value).toBe(0.15);
    expect(paramOn("dividend.vvprbis", "2026-07-01")?.value).toBe(0.18);
    expect(paramOn("dividend.vvprbis", "2025-07-01")).toBeNull();
    expect(paramsOf("royalties.cap", 2024)).toEqual([]);
  });
  it("une validation ne vaut que pour la valeur exacte et l'année validées", () => {
    const cap = paramsOf("royalties.cap", 2026)[0]!;
    const v = { key: "royalties.cap", incomeYear: 2026, value: cap.value, validatedOn: "2026-12-20" };
    expect(validationOf(cap, [v])).toEqual(v);
    expect(validationOf(cap, [{ ...v, value: cap.value - 1 }])).toBeNull();
    expect(validationOf(cap, [{ ...v, incomeYear: 2025 }])).toBeNull();
    const h2 = paramOn("dividend.vvprbis", "2026-07-01")!;
    expect(validationKey(h2)).toBe("dividend.vvprbis.from_20260701");
  });
});

describe("assemblage de l'encadré", () => {
  const income = (over: Partial<PersonalIncome> = {}): PersonalIncome => ({
    payouts: [
      {
        id: "p1",
        contextId: "pret",
        kind: "royalties",
        paidOn: "2025-05-02",
        grossEur: 1200,
        withholdingRate: 0.15,
        note: null,
        receipt: null,
        corrected: false,
      },
    ],
    personalBudgets: [],
    candidates: [],
    validations: [],
    ...over,
  });
  it("sans validation : pas de taux proposé, plafond « à valider » ; l'exercice précédent garde ses propres repères", () => {
    const v = buildPayouts(income(), "2026-12-20");
    expect(v.current).toBe(2026);
    expect(v.years.map((y) => y.year)).toEqual([2026, 2025]);
    expect(v.defaults).toEqual({ royalties: null, dividend: null, other: null });
    expect(v.years[0]!.royaltiesCap).toMatchObject({ value: 77220, validatedOn: null });
    expect(v.years[1]!.royaltiesCap).toMatchObject({ value: 75360, validatedOn: null });
    expect(v.years[1]!.royaltiesWithholding).toBeNull();
    expect(v.history).toEqual([{ year: 2025, grossEur: 1200, withheldEur: 180, netEur: 1020, unknown: 0 }]);
  });
  it("une fois validés, le plafond porte sa date et le précompte est proposé", () => {
    const v = buildPayouts(
      income({
        validations: [
          { key: "royalties.cap", incomeYear: 2026, value: 77220, validatedOn: "2026-12-20" },
          { key: "royalties.withholding", incomeYear: 2026, value: 0.15, validatedOn: "2026-12-20" },
        ],
      }),
      "2026-12-20",
    );
    expect(v.years[0]!.royaltiesCap?.validatedOn).toBe("2026-12-20");
    expect(v.defaults.royalties).toBe(0.15);
    expect(v.defaults.dividend).toBeNull();
  });
});
