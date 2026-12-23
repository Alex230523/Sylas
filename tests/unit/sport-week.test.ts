import { describe, expect, it } from "vitest";
import { sportWeek } from "@/lib/today";

const run = (day: string, km: number) => ({ day, sport: "running", distanceM: km * 1000, gym: false });
const gym = (day: string) => ({ day, sport: "strength", distanceM: null, gym: true });

describe("sportWeek", () => {
  // Le mercredi 23 décembre 2026 : la semaine va du lundi 21 au dimanche 27.
  const today = "2026-12-23";

  it("marque la salle faite, manquée, prévue ou au repos selon les jours fixes", () => {
    const week = sportWeek([gym("2026-12-21")], today, [1, 2, 3, 5]);
    expect(week.days.map((d) => d.gym)).toEqual(["done", "missed", "planned", "rest", "planned", "rest", "rest"]);
    expect(week.days.map((d) => d.today)).toEqual([false, false, true, false, false, false, false]);
    expect(week.gymDone).toBe(1);
    expect(week.gymTarget).toBe(4);
  });

  it("compte les courses et leurs kilomètres, sans jour prévu", () => {
    const week = sportWeek([run("2026-12-22", 5.24), run("2026-12-23", 7.1), run("2026-12-20", 30)], today, []);
    expect(week.days.map((d) => d.run)).toEqual(["rest", "done", "done", "rest", "rest", "rest", "rest"]);
    expect(week.runKm).toBe(12.3);
    expect(week.runs).toBe(2);
    expect(week.gymTarget).toBeNull();
    expect(week.days.every((d) => d.gym === "rest")).toBe(true);
  });

  it("deux séances de salle le même jour comptent pour un jour", () => {
    expect(sportWeek([gym("2026-12-21"), gym("2026-12-21")], today, [1]).gymDone).toBe(1);
  });
});
