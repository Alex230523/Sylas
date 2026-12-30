import { describe, expect, it } from "vitest";
import type { WorkoutFact } from "@/domains/sport/progress";
import { bestEfforts, riegel, runForecasts, weekLoad, weekLoadSentence } from "@/domains/sport/run-forecast";
import { compareWorkouts, comparisonSentence, elevationProfile, paceSecondsPerKm } from "@/domains/sport/workout-sheet";

const run = (itemId: string, day: string, km: number, minutes: number, sport: WorkoutFact["sport"] = "running"): WorkoutFact => ({
  itemId,
  day,
  sport,
  durationSeconds: minutes * 60,
  distanceM: km * 1000,
  elevationGainM: null,
  gym: false,
});

describe("meilleurs temps par distance", () => {
  it("garde la sortie la plus rapide de chaque distance, ramenée à la distance exacte", () => {
    const efforts = bestEfforts([run("a", "2026-10-01", 10.2, 56), run("b", "2026-11-01", 10, 52), run("c", "2026-11-05", 5.1, 27)]);
    expect(efforts.map((e) => [e.id, e.itemId, e.seconds])).toEqual([
      ["5k", "c", Math.round((27 * 60 * 5000) / 5100)],
      ["10k", "b", 52 * 60],
    ]);
  });

  it("ignore une sortie trop courte, trop longue, ou d'un autre sport", () => {
    expect(
      bestEfforts([run("a", "2026-10-01", 9.5, 40), run("b", "2026-10-02", 11.5, 60), run("c", "2026-10-03", 10, 30, "cycling")]),
    ).toEqual([]);
  });
});

describe("prévisions par distance", () => {
  it("part de la meilleure sortie des 120 derniers jours", () => {
    const f = runForecasts(
      [run("vieux", "2026-05-01", 10, 45), run("lent", "2026-12-01", 8, 50), run("bon", "2026-12-10", 10, 52)],
      "2026-12-30",
    );
    expect(f?.reference.itemId).toBe("bon");
    const byId = Object.fromEntries(f!.rows.map((r) => [r.id, r]));
    expect(byId["10k"]!.seconds).toBe(52 * 60);
    expect(byId["5k"]!.seconds).toBe(Math.round(riegel(52 * 60, 10000, 5000)));
    expect(byId.semi!.reliable).toBe(true);
    expect(byId.marathon!.reliable).toBe(false);
  });

  it("ne prévoit rien sans sortie récente d'au moins 3 km", () => {
    expect(runForecasts([run("a", "2026-12-20", 2, 12), run("b", "2026-01-01", 10, 50)], "2026-12-30")).toBeNull();
  });
});

describe("charge de la semaine", () => {
  // Le 30/12/2026 est un mercredi : la semaine commence le lundi 28.
  const before = [
    run("a", "2026-12-01", 10, 60),
    run("b", "2026-12-08", 10, 60),
    run("c", "2026-12-15", 10, 60),
    run("d", "2026-12-22", 10, 60),
  ];

  it("compare les kilomètres depuis lundi à la moyenne des quatre semaines d'avant", () => {
    const load = weekLoad([...before, run("e", "2026-12-29", 8, 48)], "2026-12-30");
    expect(load).toMatchObject({ thisWeekKm: 8, averageKm: 10 });
    expect(weekLoadSentence(load)).toBe("Cette semaine : 8 km, pour 10 km par semaine en moyenne sur les quatre précédentes.");
  });

  it("le dit quand la semaine dépasse nettement la moyenne, et se tait sans recul", () => {
    expect(weekLoadSentence(weekLoad([...before, run("e", "2026-12-29", 14, 90)], "2026-12-30"))).toContain("garde une sortie facile");
    expect(weekLoadSentence(weekLoad([run("e", "2026-12-29", 14, 90)], "2026-12-30"))).toBeNull();
  });
});

describe("fiche d'une séance", () => {
  const w = (id: string, minutes: number, km: number, avgHr: number | null) => ({
    id,
    title: id,
    startedAt: new Date("2026-12-01T08:00:00Z"),
    durationSeconds: minutes * 60,
    distanceM: km * 1000,
    avgHr,
    elevationGainM: null,
  });

  it("compare l'allure et le cardio à la fois d'avant", () => {
    const c = compareWorkouts(w("now", 50, 10, 148), w("before", 52, 10, 152));
    expect(c.paceDeltaSeconds).toBe(-12);
    expect(c.hrDelta).toBe(-4);
    expect(comparisonSentence(c)).toBe("12 s de moins au kilomètre, 4 battements de moins par minute.");
  });

  it("ne dit rien quand rien n'est comparable", () => {
    expect(paceSecondsPerKm(null, 5000)).toBeNull();
    expect(comparisonSentence(compareWorkouts({ ...w("a", 30, 0, null), distanceM: null }, w("b", 30, 5, null)))).toBeNull();
  });

  it("tire un profil d'altitude d'une trace, et rien sans altitude", () => {
    const points = Array.from({ length: 300 }, (_, i) => ({ lat: 50.8 + i * 0.0001, lon: 4.35, ele: 60 + (i % 50), time: null }));
    const profile = elevationProfile(points, 80)!;
    expect(profile).toHaveLength(80);
    expect(profile[0]!.km).toBe(0);
    expect(profile[79]!.km).toBeGreaterThan(3);
    expect(elevationProfile(points.map((p) => ({ ...p, ele: null })))).toBeNull();
  });
});
