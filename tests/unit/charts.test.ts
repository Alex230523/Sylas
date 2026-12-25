import { describe, expect, it } from "vitest";
import { dayRange, niceTicks, rollingMean, scale, segments, summary, valueDomain } from "@/lib/charts/scale";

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

  it("moyenne glissante : 7 jours de calendrier, 4 mesures au moins, jamais sur deux valeurs", () => {
    const day = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
    const daily = Array.from({ length: 10 }, (_, i) => ({ day: day(i + 1), value: (i + 1) * 10 }));
    const trend = rollingMean(daily);
    // Les trois premiers jours n'ont pas 4 mesures ; le 4 moyenne 10 à 40 ; le 10 moyenne les 7 derniers (40 à 100).
    expect(trend.map((p) => p.day)).toEqual([4, 5, 6, 7, 8, 9, 10].map(day));
    expect(trend[0]).toEqual({ day: day(4), value: 25 });
    expect(trend.at(-1)).toEqual({ day: day(10), value: 70 });
    // Un trou : après 8 jours sans mesure, la fenêtre repart de zéro.
    const holed = [...daily.slice(0, 5), { day: day(20), value: 500 }, { day: day(21), value: 500 }];
    expect(rollingMean(holed).map((p) => p.day)).toEqual([day(4), day(5)]);
    // Données dans le désordre, fenêtre et minimum réglables.
    expect(rollingMean([daily[2]!, daily[0]!, daily[1]!], { window: 3, min: 3 })).toEqual([{ day: day(3), value: 20 }]);
    expect(rollingMean([])).toEqual([]);
  });
});
