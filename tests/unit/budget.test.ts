import { describe, expect, it } from "vitest";
import { effectiveAiCapEur, usdToEur } from "@/ai/budget";
import { costUsd, DEFAULT_PRICES, MODELS, worstCaseCostUsd, type PriceGrid } from "@/ai/models";
import { forecastMonth } from "@/domains/budget/budget";

/** Calculs purs du budget en euros (lot 13, ADR 0044). */
describe("conversion en euros", () => {
  it("applique le taux et la TVA", () => {
    expect(usdToEur(1, { usdEurRate: 1, aiVatRate: 0.21 })).toBe(1.21);
    expect(usdToEur(2, { usdEurRate: 0.9, aiVatRate: 0 })).toBe(1.8);
    expect(usdToEur(0, { usdEurRate: 0.9, aiVatRate: 0.21 })).toBe(0);
  });
});

describe("plafond de l'IA réellement appliqué", () => {
  it("prend le plus petit de la part de l'IA et de ce que laissent les coûts fixes", () => {
    expect(effectiveAiCapEur({ monthlyCapEur: 10, aiCapEur: 2.5 }, 0)).toBe(2.5);
    expect(effectiveAiCapEur({ monthlyCapEur: 10, aiCapEur: 2.5 }, 7.25)).toBe(2.5);
    expect(effectiveAiCapEur({ monthlyCapEur: 10, aiCapEur: 2.5 }, 8.75)).toBe(1.25);
  });

  it("tombe à zéro, jamais en dessous, quand les coûts fixes dépassent le plafond", () => {
    expect(effectiveAiCapEur({ monthlyCapEur: 10, aiCapEur: 2.5 }, 11.12)).toBe(0);
  });
});

describe("projection de fin de mois", () => {
  it("prolonge le rythme de l'IA, sans dépasser son plafond, et compte les coûts fixes en entier", () => {
    expect(forecastMonth({ fixedEur: 7.25, aiSpentEur: 0.5, aiCapEur: 2.5, elapsedDays: 10, monthDays: 30 })).toEqual({
      aiForecastEur: 1.5,
      totalForecastEur: 8.75,
    });
    expect(forecastMonth({ fixedEur: 7.25, aiSpentEur: 2, aiCapEur: 2.5, elapsedDays: 5, monthDays: 30 })).toEqual({
      aiForecastEur: 2.5,
      totalForecastEur: 9.75,
    });
  });

  it("le premier jour compte pour un jour entier", () => {
    expect(forecastMonth({ fixedEur: 0, aiSpentEur: 0.1, aiCapEur: 10, elapsedDays: 0, monthDays: 31 }).aiForecastEur).toBe(3.1);
  });
});

describe("grille de prix passée en paramètre", () => {
  it("remplace la grille du code pour un modèle, et retombe sur Opus pour un inconnu", () => {
    const usage = { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const grid: PriceGrid = { ...DEFAULT_PRICES, [MODELS.haiku]: { base: { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 } } };
    expect(costUsd(MODELS.haiku, usage, grid)).toBeCloseTo(0.0015, 8);
    expect(costUsd(MODELS.haiku, usage)).toBeCloseTo(0.00015, 8);
    expect(costUsd("claude-inconnu", usage, grid)).toBe(costUsd(MODELS.opus, usage));
    expect(worstCaseCostUsd(MODELS.haiku, 1000, 100, grid)).toBeCloseTo(0.0015, 8);
  });
});
