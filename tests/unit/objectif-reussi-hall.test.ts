import { describe, expect, it } from "vitest";
import { hallProposal, type SportGoal } from "@/domains/sport/goals";

/** Objectif réussi : la proposition d'inscription au Hall of Fame. Données fictives. */
const race = (patch: Partial<SportGoal> = {}): SportGoal => ({
  id: "11111111-1111-4111-8111-111111111111",
  title: "Courir 10 km",
  kind: "race",
  sport: "running",
  metric: null,
  target: null,
  startsOn: null,
  endsOn: null,
  raceOn: "2026-12-20",
  raceDistanceM: 10_000,
  raceTargetSeconds: 3120,
  status: "achieved",
  achievedAt: new Date("2026-12-20T10:00:00Z"),
  resultItemId: null,
  progress: null,
  daysLeft: -10,
  result: null,
  eventName: "10 km de Fictiville",
  countdown: null,
  state: "confirmed",
  steps: [],
  longest: null,
  resultConfirmedAt: new Date("2026-12-20T12:00:00Z"),
  resultSeconds: 3102,
  hallOfFame: false,
  hallDeclined: false,
  trophyId: null,
  createdOn: "2026-11-01",
  ...patch,
});

describe("objectif réussi : proposer le Hall of Fame", () => {
  it("course sous le temps visé : proposée, avec l'écart", () => {
    expect(hallProposal(race())).toEqual({ title: "10 km de Fictiville", detail: "en 51 min 42 s, 18 s sous ton objectif" });
    expect(hallProposal(race({ resultSeconds: 3120 }))?.detail).toBe("en 52 min 00 s, pile ton objectif");
    expect(hallProposal(race({ raceTargetSeconds: null }))?.detail).toBe("en 51 min 42 s");
  });

  it("au-dessus du temps visé, pas confirmée, déjà cochée, déjà au Hall of Fame, ou « Plus tard » : rien", () => {
    expect(hallProposal(race({ resultSeconds: 3200 }))).toBeNull();
    expect(hallProposal(race({ resultConfirmedAt: null }))).toBeNull();
    expect(hallProposal(race({ hallOfFame: true }))).toBeNull();
    expect(hallProposal(race({ trophyId: "22222222-2222-4222-8222-222222222222" }))).toBeNull();
    expect(hallProposal(race({ hallDeclined: true }))).toBeNull();
    expect(hallProposal(race({ status: "active" }))).toBeNull();
  });

  it("objectif de volume atteint : proposé", () => {
    const volume = race({
      kind: "volume",
      title: "500 km en 2026",
      eventName: null,
      raceOn: null,
      resultConfirmedAt: null,
      resultSeconds: null,
    });
    expect(hallProposal(volume)).toEqual({ title: "500 km en 2026", detail: "objectif atteint" });
  });
});
