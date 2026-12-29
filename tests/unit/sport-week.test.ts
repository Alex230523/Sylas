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

  it("donne la semaine passée entière, pour comparer", () => {
    const week = sportWeek(
      [gym("2026-12-14"), gym("2026-12-16"), run("2026-12-20", 8.04), run("2026-12-13", 5), gym("2026-12-21")],
      today,
      [1, 3],
    );
    expect(week.previous).toEqual({ gymDone: 2, runKm: 8, runs: 1 });
    expect(week.gymDone).toBe(1);
  });

  it("compte les semaines d'affilée avec au moins une séance", () => {
    // Cette semaine, la passée et celle d'avant ; un trou la semaine du 30 novembre arrête la série.
    const facts = [gym("2026-12-21"), run("2026-12-17", 5), gym("2026-12-08"), gym("2026-11-25")];
    expect(sportWeek(facts, today, []).streakWeeks).toBe(3);
  });

  it("une semaine en cours encore vide ne casse pas la série ; une semaine passée vide, si", () => {
    expect(sportWeek([run("2026-12-17", 5), gym("2026-12-08")], today, []).streakWeeks).toBe(2);
    expect(sportWeek([gym("2026-12-08")], today, []).streakWeeks).toBe(0);
    expect(sportWeek([], today, []).streakWeeks).toBe(0);
  });

  it("ignore une séance datée dans le futur", () => {
    expect(sportWeek([gym("2026-12-29")], today, []).streakWeeks).toBe(0);
  });
});
