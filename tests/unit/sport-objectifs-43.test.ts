import { describe, expect, it } from "vitest";
import {
  countdown,
  formatRaceTime,
  goalState,
  longestSince,
  parseRaceTime,
  stepStates,
  targetPace,
  type WorkoutFact,
} from "@/domains/sport/progress";

/** Plan unique 43 : objectifs datés, compte à rebours, étapes. Données fictives. */

const run = (itemId: string, day: string, km: number, sport: WorkoutFact["sport"] = "running"): WorkoutFact => ({
  itemId,
  day,
  sport,
  durationSeconds: km * 330,
  distanceM: km * 1000,
  elevationGainM: null,
  gym: false,
});

describe("compte à rebours", () => {
  it("dit aujourd'hui, demain, les jours puis les semaines", () => {
    expect(countdown("2027-03-01", "2027-03-01")).toEqual({ days: 0, label: "aujourd'hui" });
    expect(countdown("2027-03-01", "2027-03-02").label).toBe("demain");
    expect(countdown("2027-03-01", "2027-03-11").label).toBe("dans 10 jours");
    expect(countdown("2027-03-01", "2027-03-16").label).toBe("dans 2 semaines et 1 jour");
    expect(countdown("2027-03-01", "2027-03-29").label).toBe("dans 4 semaines");
  });

  it("dit qu'une date est passée", () => {
    expect(countdown("2027-03-02", "2027-03-01").label).toBe("c'était hier");
    expect(countdown("2027-03-10", "2027-03-01")).toEqual({ days: -9, label: "passée depuis 9 jours" });
  });
});

describe("temps de course", () => {
  it("lit les écritures courantes", () => {
    expect(parseRaceTime("1:45:12")).toBe(6312);
    expect(parseRaceTime("52:03")).toBe(3123);
    expect(parseRaceTime("1 h 45")).toBe(6300);
    expect(parseRaceTime("1h45min12s")).toBe(6312);
    expect(parseRaceTime("105")).toBe(6300);
    expect(parseRaceTime("")).toBeNull();
    expect(parseRaceTime("bientôt")).toBeNull();
    expect(parseRaceTime("1:75")).toBeNull();
  });

  it("écrit un temps et une allure", () => {
    expect(formatRaceTime(6312)).toBe("1 h 45 min 12 s");
    expect(formatRaceTime(3123)).toBe("52 min 03 s");
    expect(targetPace(21_100, 7200)).toBe("5:41 /km");
  });
});

describe("étapes", () => {
  const steps = [
    { id: "a", label: "10 km", dueOn: "2027-02-01", distanceM: 10_000, doneOn: null },
    { id: "b", label: "15 km", dueOn: "2027-02-15", distanceM: 15_000, doneOn: null },
    { id: "c", label: "Dossard retiré", dueOn: null, distanceM: null, doneOn: "2027-02-20" },
    { id: "d", label: "18 km", dueOn: "2027-04-01", distanceM: 18_000, doneOn: null },
  ];
  const facts = [
    run("avant", "2027-01-01", 16), // avant le début de la préparation : ne compte pas
    run("r1", "2027-01-20", 9.8), // 98 % de 10 km : atteinte
    run("velo", "2027-01-25", 40, "cycling"),
  ];

  it("se cochent seules par une sortie, ou à la main, et signalent le retard", () => {
    const states = stepStates(steps, facts, { sport: null, since: "2027-01-10", today: "2027-03-01" });
    expect(states.map((s) => [s.id, s.state, s.reachedOn, s.itemId])).toEqual([
      ["a", "reached", "2027-01-20", "r1"],
      ["b", "late", null, null],
      ["c", "reached", "2027-02-20", null],
      ["d", "pending", null, null],
    ]);
  });

  it("garde la plus longue sortie de la préparation, dans le bon sport", () => {
    expect(longestSince(facts, null, "2027-01-10", "2027-03-01")?.itemId).toBe("r1");
    expect(longestSince(facts, "cycling", "2027-01-10", "2027-03-01")?.itemId).toBe("velo");
  });
});

describe("état d'un objectif daté", () => {
  const base = { kind: "race" as const, status: "active" as const, raceOn: "2027-05-30", endsOn: null, confirmed: false };
  it("suit la date, le résultat et l'abandon", () => {
    expect(goalState({ ...base, today: "2027-05-01" })).toBe("upcoming");
    expect(goalState({ ...base, today: "2027-05-30" })).toBe("today");
    expect(goalState({ ...base, today: "2027-06-02" })).toBe("past");
    expect(goalState({ ...base, status: "achieved", today: "2027-06-02" })).toBe("achieved");
    expect(goalState({ ...base, status: "achieved", confirmed: true, today: "2027-06-02" })).toBe("confirmed");
    expect(goalState({ ...base, status: "abandoned", today: "2027-06-02" })).toBe("abandoned");
  });
});
