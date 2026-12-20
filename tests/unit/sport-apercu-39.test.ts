import { describe, expect, it } from "vitest";
import { overview, parsePeriod, periodStats, planCheck, sectionOf } from "@/domains/sport/overview";
import type { WorkoutFact } from "@/domains/sport/progress";
import { sameActivity } from "@/domains/sport/workouts";

/** Plan unique 39 : aperçu du sport et doublons d'Apple Santé (fonctions pures). Données fictives. */
const fact = (day: string, sport: WorkoutFact["sport"], extra: Partial<WorkoutFact> = {}): WorkoutFact => ({
  itemId: `${day}-${sport}-${Math.random()}`,
  day,
  sport,
  durationSeconds: 3600,
  distanceM: null,
  elevationGainM: null,
  gym: false,
  ...extra,
});

describe("plan unique 39 : sections", () => {
  it("salle, course, trek, autres", () => {
    expect(sectionOf({ sport: "strength", gym: false })).toBe("salle");
    expect(sectionOf({ sport: "other", gym: true })).toBe("salle");
    expect(sectionOf({ sport: "running", gym: false })).toBe("course");
    expect(sectionOf({ sport: "hiking", gym: false })).toBe("trek");
    expect(sectionOf({ sport: "cycling", gym: false })).toBe("autres");
    expect(sectionOf({ sport: "walking", gym: false })).toBe("autres");
  });

  it("période : 7, 28 ou 90 jours, 28 par défaut", () => {
    expect(parsePeriod("7")).toBe(7);
    expect(parsePeriod("90")).toBe(90);
    expect(parsePeriod("30")).toBe(28);
    expect(parsePeriod(undefined)).toBe(28);
  });
});

describe("plan unique 39 : statistiques d'une période", () => {
  it("volume, fréquence, distance, dénivelé, régularité ; une mesure absente n'est pas un zéro", () => {
    const facts = [
      fact("2027-03-01", "running", { distanceM: 10_000, elevationGainM: 120 }),
      fact("2027-03-03", "strength", { durationSeconds: null, gym: true }),
      fact("2027-03-03", "cycling", { distanceM: 30_000 }),
      fact("2027-03-20", "running", { distanceM: 5_000 }),
    ];
    const s = periodStats(facts, "2027-03-01", "2027-03-28");
    expect(s).toMatchObject({
      sessions: 4,
      activeDays: 3,
      durationSeconds: 3 * 3600,
      missingDuration: 1,
      distanceM: 45_000,
      elevationM: 120,
    });
    expect(s.perWeek).toBe(1);
    expect([s.activeWeeks, s.weeks]).toEqual([2, 4]);
    const none = periodStats([fact("2027-03-02", "strength")], "2027-03-01", "2027-03-07");
    expect(none.distanceM).toBeNull();
    expect(none.elevationM).toBeNull();
    expect(periodStats([], "2027-03-01", "2027-03-07")).toMatchObject({ sessions: 0, distanceM: null, durationSeconds: 0 });
  });

  it("prévu et réalisé ne se confondent pas : manqués, hors plan, à confirmer", () => {
    // Lundi 1er mars 2027 ; jours prévus : lundi (1) et jeudi (4).
    const facts = [fact("2027-03-01", "strength"), fact("2027-03-02", "running"), fact("2027-03-08", "strength")];
    expect(planCheck(facts, [1, 4], "2027-03-01", "2027-03-14", ["2027-03-11"])).toEqual({
      planned: 4,
      done: 2,
      missed: 2,
      extra: 1,
      pending: 1,
    });
    expect(planCheck(facts, [], "2027-03-01", "2027-03-14", [])).toMatchObject({ planned: 0, extra: 3 });
  });

  it("progression : contre la période d'avant de même longueur, seulement s'il y a de quoi comparer", () => {
    const facts = [
      fact("2027-03-02", "running", { distanceM: 8000 }),
      fact("2027-03-10", "running", { distanceM: 12_000 }),
      fact("2027-03-12", "running", { distanceM: 4000 }),
    ];
    const o = overview(facts, 7, "2027-03-14", [1, 4]);
    expect(o).toMatchObject({ from: "2027-03-08", to: "2027-03-14" });
    expect(o.progression.duration).toEqual({ current: 7200, previous: 3600, percent: 100 });
    expect(o.progression.distance).toEqual({ current: 16_000, previous: 8000, percent: 100 });
    expect(o.bySection.course.sessions).toBe(2);
    expect(overview(facts.slice(1), 7, "2027-03-14", []).progression.duration).toBeNull();
  });
});

describe("plan unique 39 : la même activité reçue deux fois", () => {
  const run = { sport: "running" as const, startedAt: new Date("2027-03-10T07:00:00Z"), durationSeconds: 3000 };
  it("même sport, début à 10 minutes près, durées proches : la même activité", () => {
    expect(sameActivity(run, { ...run, startedAt: new Date("2027-03-10T07:03:00Z"), durationSeconds: 2950 })).toBe(true);
    expect(sameActivity(run, { ...run, sport: "other" })).toBe(true);
  });
  it("sport différent, début trop loin ou durée trop différente : deux activités", () => {
    expect(sameActivity(run, { ...run, sport: "cycling" })).toBe(false);
    expect(sameActivity(run, { ...run, startedAt: new Date("2027-03-10T07:20:00Z") })).toBe(false);
    expect(sameActivity(run, { ...run, durationSeconds: 900 })).toBe(false);
    expect(sameActivity(run, { ...run, durationSeconds: null })).toBe(true);
  });
});
