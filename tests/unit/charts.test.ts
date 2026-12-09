import { describe, expect, it } from "vitest";
import { dayRange, niceTicks, scale, segments, summary, valueDomain } from "@/lib/charts/scale";

/** Calculs des graphiques d'évolution (ADR 0042) : bornes, graduations, jours, courbe interrompue. */
describe("graphiques d'évolution", () => {
  it("laisse de l'air autour des valeurs, et une marge à une série plate", () => {
    const [lo, hi] = valueDomain([50, 60]);
    expect(lo).toBeLessThan(50);
    expect(hi).toBeGreaterThan(60);
    expect(valueDomain([72, 72])).toEqual([64.8, 79.2]);
    expect(valueDomain([])).toEqual([0, 1]);
    expect(valueDomain([3, 8], { zero: true })[0]).toBe(0);
  });

  it("gradue avec des pas ronds", () => {
    expect(niceTicks(0, 100, 4)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(48.3, 61.7, 4)).toEqual([50, 52.5, 55, 57.5, 60]);
    expect(niceTicks(6.1, 8.4, 4)).toEqual([6.5, 7, 7.5, 8]);
    expect(niceTicks(5, 5)).toEqual([5]);
  });

  it("place une valeur sur l'axe, en sens inverse pour le SVG", () => {
    expect(scale(5, [0, 10], [100, 0])).toBe(50);
    expect(scale(3, [3, 3], [0, 10])).toBe(5);
  });

  it("compte les jours d'une période, bornes comprises, à travers les mois", () => {
    expect(dayRange("2026-11-29", "2026-12-02")).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
  });

  it("lève le crayon après plusieurs jours sans mesure", () => {
    const points = ["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-09", "2026-12-10"].map((day) => ({ day, value: 1 }));
    expect(segments(points).map((s) => s.map((p) => p.day))).toEqual([
      ["2026-12-01", "2026-12-02", "2026-12-04"],
      ["2026-12-09", "2026-12-10"],
    ]);
    expect(segments(points, 10)).toHaveLength(1);
  });

  it("résume la série pour un lecteur d'écran", () => {
    expect(summary([6, 7, 8])).toEqual({ min: 6, max: 8, mean: 7 });
    expect(summary([])).toBeNull();
  });
});
