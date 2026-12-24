import { describe, expect, it } from "vitest";
import { sportWeekHealth } from "@/lib/health-tiles";

describe("sportWeekHealth", () => {
  const today = "2026-12-23";
  const steps = [
    { day: "2026-12-14", value: 20000 }, // hors des sept jours d'avant hier
    { day: "2026-12-16", value: 6000 },
    { day: "2026-12-18", value: 8000 },
    { day: "2026-12-21", value: 10000 },
    { day: "2026-12-22", value: 9000 },
    { day: "2026-12-23", value: 1200 }, // aujourd'hui, journée en cours : ne compte pas
  ];

  it("donne les pas d'hier et l'habitude des sept jours d'avant", () => {
    const view = sportWeekHealth(steps, [], today, null);
    expect(view.stepsYesterday).toBe(9000);
    expect(view.stepsUsual).toBe(8000);
  });

  it("ne compare pas avec moins de trois jours mesurés", () => {
    expect(sportWeekHealth(steps.slice(3), [], today, null).stepsUsual).toBeNull();
    expect(sportWeekHealth([], [], today, null).stepsYesterday).toBeNull();
  });

  it("prend le dernier poids mesuré, quel que soit l'ordre, et garde le poids idéal", () => {
    const weight = [
      { day: "2026-12-20", value: 78.4 },
      { day: "2026-12-10", value: 79.1 },
    ];
    expect(sportWeekHealth([], weight, today, 76)).toMatchObject({ weightKg: 78.4, idealWeightKg: 76 });
  });
});
