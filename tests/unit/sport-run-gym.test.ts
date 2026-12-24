import { describe, expect, it } from "vitest";
import { recentRecords, weeklyRunGym, type WorkoutFact } from "@/domains/sport/progress";

const fact = (day: string, extra: Partial<WorkoutFact>): WorkoutFact => ({
  itemId: `${day}-${extra.sport ?? "running"}-${extra.distanceM ?? 0}`,
  day,
  sport: "running",
  durationSeconds: 3000,
  distanceM: null,
  elevationGainM: null,
  gym: false,
  ...extra,
});

describe("weeklyRunGym", () => {
  // Le jeudi 24 décembre 2026 : semaine 52, qui commence le lundi 21.
  const today = "2026-12-24";

  it("donne douze semaines, la plus ancienne d'abord, la dernière en cours", () => {
    const weeks = weeklyRunGym([], today, 12);
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toMatchObject({ weekStart: "2026-10-05", week: 41, current: false });
    expect(weeks[11]).toMatchObject({ weekStart: "2026-12-21", week: 52, current: true, runKm: 0, gymSessions: 0 });
  });

  it("compte les kilomètres de course et les séances de salle, pas le reste", () => {
    const weeks = weeklyRunGym(
      [
        fact("2026-12-21", { distanceM: 8200 }),
        fact("2026-12-23", { distanceM: 7540 }),
        fact("2026-12-22", { sport: "strength", gym: true }),
        fact("2026-12-22", { sport: "strength", gym: true, distanceM: 1 }),
        fact("2026-12-22", { sport: "cycling", distanceM: 30000 }),
        fact("2026-12-20", { distanceM: 5000 }),
      ],
      today,
      2,
    );
    expect(weeks.map((w) => [w.runKm, w.gymSessions])).toEqual([
      [5, 0],
      [15.7, 2],
    ]);
  });
});

describe("recentRecords", () => {
  it("donne les records les plus récents d'abord, trois au plus", () => {
    const records = recentRecords([
      fact("2026-11-29", { distanceM: 21000, durationSeconds: 6720 }),
      fact("2026-12-14", { distanceM: 10000, durationSeconds: 2970 }),
      fact("2026-12-01", { sport: "cycling", distanceM: 60000, durationSeconds: 9000 }),
    ]);
    expect(records.length).toBeGreaterThan(0);
    expect(records.length).toBeLessThanOrEqual(3);
    const days = records.map((r) => r.day);
    expect(days).toEqual([...days].sort().reverse());
  });

  it("ne donne rien sans séance", () => {
    expect(recentRecords([])).toEqual([]);
  });
});
