import { describe, expect, it } from "vitest";
import { commuteHabits, formatCommute, habitSentence, median, type MeasuredCommute } from "@/domains/calendar/commute-format";
import { DEFAULT_MONTHLY_QUOTA, formatDistance, FREE_MONTHLY_CALLS, MAX_MONTHLY_QUOTA } from "@/domains/calendar/routes";
import { googleRoutesService } from "@/lib/env";

const commute = (day: number, minutes: number, mode: MeasuredCommute["mode"] = "bike", from = "a", to = "b"): MeasuredCommute => ({
  fromPlaceId: from,
  toPlaceId: to,
  leftAt: new Date(Date.UTC(2027, 0, day, 7, 30)),
  seconds: minutes * 60,
  mode,
});

describe("trajets : durées apprises (ADR 0085)", () => {
  it("écrit une durée à la minute, jamais « 0 min »", () => {
    expect(formatCommute(20)).toBe("1 min");
    expect(formatCommute(24 * 60 + 20)).toBe("24 min");
    expect(formatCommute(65 * 60)).toBe("1 h 05");
    expect(median([30, 10, 20])).toBe(20);
    expect(median([10, 20, 30, 41])).toBe(25);
  });

  it("ne parle d'habitude qu'à partir de trois trajets", () => {
    const [two] = commuteHabits([commute(1, 24), commute(2, 26)]);
    expect(two).toMatchObject({ count: 2, usualSeconds: null, lastSeconds: 26 * 60 });
    expect(habitSentence(two!)).toBe("26 min la dernière fois");
    const [three] = commuteHabits([commute(1, 24), commute(2, 31), commute(3, 21)]);
    expect(three).toMatchObject({ count: 3, usualSeconds: 24 * 60 });
    expect(habitSentence(three!)).toBe("d'habitude 24 min (de 21 min à 31 min)");
    expect(habitSentence({ usualSeconds: 600, fastestSeconds: 590, slowestSeconds: 610, lastSeconds: 600 })).toBe("d'habitude 10 min");
  });

  it("sépare l'aller du retour et le vélo du tram, le plus récent d'abord", () => {
    const habits = commuteHabits([
      commute(1, 24, "bike"),
      commute(2, 35, "transit"),
      commute(3, 28, "bike", "b", "a"),
      commute(4, 40, null),
    ]);
    expect(habits.map((h) => [h.fromPlaceId, h.toPlaceId, h.mode])).toEqual([
      ["a", "b", null],
      ["b", "a", "bike"],
      ["a", "b", "transit"],
      ["a", "b", "bike"],
    ]);
  });

  it("lit l'habitude sur les douze derniers trajets seulement", () => {
    // Quinze vieux trajets de 40 minutes, puis douze de 20 : l'habitude est de 20 minutes.
    const old = Array.from({ length: 15 }, (_, i) => commute(i + 1, 40));
    const recent = Array.from({ length: 12 }, (_, i) => commute(i + 16, 20));
    const [habit] = commuteHabits([...old, ...recent]);
    expect(habit).toMatchObject({ count: 27, usualSeconds: 20 * 60, slowestSeconds: 20 * 60 });
  });
});

describe("itinéraires Google (ADR 0086)", () => {
  it("écrit une distance en mètres ou en kilomètres", () => {
    expect(formatDistance(850)).toBe("850 m");
    expect(formatDistance(6200)).toBe("6,2 km");
  });

  it("l'adresse de l'API : Google par défaut, « off » coupe, http seulement vers localhost", () => {
    expect(googleRoutesService({})).toEqual({ baseUrl: "https://routes.googleapis.com" });
    expect(googleRoutesService({ SYLAS_GOOGLE_ROUTES_URL: "off" })).toBeUndefined();
    expect(googleRoutesService({ SYLAS_GOOGLE_ROUTES_URL: "http://127.0.0.1:3110/" })).toEqual({ baseUrl: "http://127.0.0.1:3110" });
    expect(() => googleRoutesService({ SYLAS_GOOGLE_ROUTES_URL: "http://routes.example.test" })).toThrow(/https/);
  });

  it("le quota proposé et son plafond restent sous le palier gratuit mensuel", () => {
    expect(DEFAULT_MONTHLY_QUOTA).toBeLessThan(MAX_MONTHLY_QUOTA);
    expect(MAX_MONTHLY_QUOTA).toBeLessThan(FREE_MONTHLY_CALLS);
  });
});
