import { describe, expect, it } from "vitest";
import { MAX_PERIOD_DAYS, resolvePeriod } from "@/domains/health/periods";

/** La période des courbes de Santé › Mesures : durée courante, tout l'historique, ou deux dates. */
describe("période des courbes de santé", () => {
  const today = "2026-12-25";

  it("donne 30 jours par défaut, avec la période d'avant de même durée", () => {
    expect(resolvePeriod({}, today, null)).toEqual({
      key: "30",
      from: "2026-11-26",
      to: today,
      days: 30,
      previousFrom: "2026-10-27",
      capped: false,
    });
    expect(resolvePeriod({ periode: "7" }, today, null)).toMatchObject({ key: "7", from: "2026-12-19", previousFrom: "2026-12-12" });
    expect(resolvePeriod({ periode: "n'importe quoi" }, today, null).key).toBe("30");
  });

  it("« tout » part du premier jour mesuré et ne compare à rien", () => {
    expect(resolvePeriod({ periode: "tout" }, today, "2026-03-03")).toEqual({
      key: "tout",
      from: "2026-03-03",
      to: today,
      days: 298,
      previousFrom: null,
      capped: false,
    });
    // Rien de mesuré : il n'y a pas de « tout » à montrer.
    expect(resolvePeriod({ periode: "tout" }, today, null).key).toBe("30");
  });

  it("borne « tout » à cinq ans et le dit", () => {
    const period = resolvePeriod({ periode: "tout" }, today, "2015-01-01");
    expect(period).toMatchObject({ key: "tout", days: MAX_PERIOD_DAYS, capped: true, to: today });
    expect(period.from > "2015-01-01").toBe(true);
  });

  it("accepte deux dates choisies, bornes comprises, et la période d'avant qui les précède", () => {
    expect(resolvePeriod({ du: "2026-11-01", au: "2026-11-14" }, today, null)).toEqual({
      key: "dates",
      from: "2026-11-01",
      to: "2026-11-14",
      days: 14,
      previousFrom: "2026-10-18",
      capped: false,
    });
    expect(resolvePeriod({ du: today, au: today }, today, null)).toMatchObject({ key: "dates", days: 1 });
  });

  it("retombe sur 30 jours quand les dates sont inversées, futures, impossibles ou trop éloignées", () => {
    for (const asked of [
      { du: "2026-11-14", au: "2026-11-01" },
      { du: "2026-12-20", au: "2026-12-26" },
      { du: "2026-02-31", au: "2026-03-05" },
      { du: "hier", au: "2026-03-05" },
      { du: "2026-03-05" },
      { du: "2019-01-01", au: "2026-12-01" },
      // Un paramètre répété dans l'adresse (une liste) n'est pas lu.
      { periode: ["7", "90"] },
      { du: ["2026-11-01"], au: "2026-11-14" },
    ])
      expect(resolvePeriod(asked, today, null).key).toBe("30");
  });
});
