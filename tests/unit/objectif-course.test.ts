import { describe, expect, it } from "vitest";
import { formatRaceTarget, parsePace, raceTimeText } from "@/domains/sport/progress";

/** Objectif de course (29/12/2026) : une cible se lit en allure par km ou en temps total, au choix. */
describe("cible d'une course", () => {
  it("l'allure d'abord, ou le temps d'abord", () => {
    expect(formatRaceTarget(10_000, 3120, "pace")).toEqual({ main: "5:12 /km", other: "52 min 00 s" });
    expect(formatRaceTarget(10_000, 3120, "total")).toEqual({ main: "52 min 00 s", other: "5:12 /km" });
    // En une ligne, pour les meilleurs temps, les prévisions et les progrès.
    expect(raceTimeText(10_000, 3120, "pace")).toBe("5:12 /km (52 min 00 s)");
    expect(raceTimeText(21_097.5, 7110, "total")).toBe("1 h 58 min 30 s (5:37 /km)");
  });

  it("une allure saisie se lit de plusieurs façons", () => {
    expect(parsePace("5:12")).toBe(312);
    expect(parsePace("5'12")).toBe(312);
    expect(parsePace("5 min 12")).toBe(312);
    expect(parsePace("6 min")).toBe(360);
    expect(parsePace("5:12 /km")).toBe(312);
  });

  it("illisible ou hors de 2 à 20 min par km : rien", () => {
    for (const value of ["", "vite", "5", "1:30", "25:00", "5:75"]) expect(parsePace(value)).toBeNull();
  });
});
