import { describe, expect, it } from "vitest";
import { delta, monthSummary } from "@/domains/sport/month-summary";
import type { WorkoutFact } from "@/domains/sport/progress";

const fact = (day: string, sport: WorkoutFact["sport"], minutes: number, km: number | null = null, gym = false): WorkoutFact => ({
  itemId: `${day}-${sport}-${minutes}`,
  day,
  sport,
  durationSeconds: minutes * 60,
  distanceM: km === null ? null : km * 1000,
  elevationGainM: null,
  gym,
});

const facts = [
  fact("2026-11-03", "running", 50, 9),
  fact("2026-11-18", "strength", 60, null, true),
  fact("2026-11-28", "running", 70, 12),
  fact("2026-12-02", "running", 45, 8),
  fact("2026-12-02", "strength", 60, null, true),
  fact("2026-12-15", "running", 80, 14.2),
  fact("2026-12-20", "strength", 75, null, true),
];

describe("bilan du mois", () => {
  it("compte le mois en cours jusqu'à aujourd'hui, face au même nombre de jours du mois d'avant", () => {
    const m = monthSummary(facts, "2026-12-20");
    expect(m).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-20",
      label: "décembre 2026",
      complete: false,
      previousLabel: "novembre 2026",
    });
    expect(m.current).toEqual({ sessions: 4, activeDays: 3, minutes: 260, gymSessions: 2, runs: 2, runKm: 22.2, longestRunKm: 14.2 });
    // Novembre du 1er au 20 : la sortie du 28 n'y est pas.
    expect(m.previous).toMatchObject({ sessions: 2, runs: 1, runKm: 9, gymSessions: 1 });
  });

  it("les trois premiers jours d'un mois, donne le mois qui vient de finir, en entier", () => {
    const m = monthSummary(facts, "2027-01-02");
    expect(m).toMatchObject({ from: "2026-12-01", to: "2026-12-31", complete: true, label: "décembre 2026" });
    expect(m.current.sessions).toBe(4);
    expect(m.previous).toMatchObject({ sessions: 3, runKm: 21 });
    expect(monthSummary(facts, "2027-01-04")).toMatchObject({ from: "2027-01-01", complete: false });
  });

  it("le 31 d'un mois se compare à un mois de 30 jours entier, sans déborder", () => {
    const m = monthSummary(facts, "2026-12-31");
    expect(m.previous.sessions).toBe(3);
    expect(monthSummary(facts, "2026-03-31").previousLabel).toBe("février 2026");
  });

  it("un mois sans séance donne des zéros, pas une erreur", () => {
    expect(monthSummary([], "2026-12-20").current).toEqual({
      sessions: 0,
      activeDays: 0,
      minutes: 0,
      gymSessions: 0,
      runs: 0,
      runKm: 0,
      longestRunKm: null,
    });
  });

  it("écrit l'écart avec le mois d'avant", () => {
    expect([delta(4, 2), delta(2, 4), delta(3, 3), delta(22.2, 9, 1)]).toEqual(["+ 2", "− 2", "=", "+ 13,2"]);
  });
});
