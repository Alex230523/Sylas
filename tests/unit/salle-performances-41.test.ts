import { describe, expect, it } from "vitest";
import {
  exerciseSummary,
  explainSuggestion,
  formatLoadValue,
  formatSet,
  formatVolume,
  recentMuscles,
  sessionVolume,
  type LoggedSet,
} from "@/domains/sport/performance";

/** Plan unique 41 : performances de salle (fonctions pures). Données fictives. */
let n = 0;
const set = (workoutId: string, day: string, patch: Partial<LoggedSet> = {}): LoggedSet => ({
  id: `s${++n}`,
  workoutId,
  day,
  startedAt: new Date(`${day}T18:00:00Z`),
  exerciseId: "bench",
  exercisePosition: 1,
  setNumber: n,
  targetUnit: "reps",
  amount: 8,
  load: 60,
  loadUnit: "kg",
  invalid: false,
  ...patch,
});

describe("plan unique 41 : volume, unités cohérentes", () => {
  it("kilos soulevés, répétitions sans charge, secondes et mètres ne s'additionnent jamais entre eux", () => {
    const v = sessionVolume([
      set("w1", "2027-03-01", { amount: 10, load: 60 }),
      set("w1", "2027-03-01", { amount: 10, load: 100, loadUnit: "lb" }),
      set("w1", "2027-03-01", { amount: 12, load: null }),
      set("w1", "2027-03-01", { targetUnit: "seconds", amount: 45, load: null }),
      set("w1", "2027-03-01", { targetUnit: "meters", amount: 20, load: 24 }),
    ]);
    expect(v.kg).toBeCloseTo(600 + 10 * 45.359237, 3);
    expect(v).toMatchObject({ reps: 12, seconds: 45, meters: 20 });
    expect(sessionVolume([set("w1", "2027-03-01", { targetUnit: "seconds", amount: 30, load: null })])).toEqual({
      kg: null,
      reps: null,
      seconds: 30,
      meters: null,
    });
  });

  it("une série invalidée ne compte nulle part", () => {
    expect(sessionVolume([set("w1", "2027-03-01"), set("w1", "2027-03-01", { amount: 20, load: 200, invalid: true })]).kg).toBe(480);
  });
});

describe("plan unique 41 : dernière fois et records", () => {
  it("données insuffisantes : aucune série valide, ou seulement la séance en cours", () => {
    expect(exerciseSummary([])).toEqual({ sessions: 0, last: null, maxLoad: null, repsAtLoad: [], bestVolume: [] });
    expect(exerciseSummary([set("w1", "2027-03-01", { invalid: true })]).sessions).toBe(0);
    const only = exerciseSummary([set("w1", "2027-03-01")], { beforeWorkout: "w1" });
    expect(only.last).toBeNull();
    expect(only.maxLoad).toMatchObject({ load: 60, workoutId: "w1" });
  });

  it("la dernière fois est la séance précédente ; charge maximale en kilos, livres converties", () => {
    const sets = [
      set("w1", "2027-03-01", { load: 60, amount: 10 }),
      set("w2", "2027-03-04", { load: 135, loadUnit: "lb", amount: 6 }),
      set("w3", "2027-03-08", { load: 62.5, amount: 5 }),
    ];
    const s = exerciseSummary(sets, { beforeWorkout: "w3" });
    expect(s.sessions).toBe(3);
    expect(s.last!.workoutId).toBe("w2");
    expect(s.maxLoad).toMatchObject({ load: 62.5, loadUnit: "kg", workoutId: "w3" });
    expect(formatLoadValue(135, "lb")).toBe("135 lb (61,2 kg)");
  });

  it("répétitions à charge égale : par charge (135 lb et 61,23 kg sont la même barre), de la plus lourde à la plus légère", () => {
    const s = exerciseSummary([
      set("w1", "2027-03-01", { load: 61.23, amount: 6 }),
      set("w2", "2027-03-04", { load: 135, loadUnit: "lb", amount: 8 }),
      set("w2", "2027-03-04", { load: 50, amount: 12 }),
      set("w3", "2027-03-08", { load: 50, amount: 10 }),
    ]);
    expect(s.repsAtLoad.map((r) => [r.load, r.loadUnit, r.reps])).toEqual([
      [135, "lb", 8],
      [50, "kg", 12],
    ]);
  });

  it("une correction se voit au calcul suivant : la série corrigée compte telle qu'elle est", () => {
    const before = exerciseSummary([set("w1", "2027-03-01", { load: 100, amount: 1 }), set("w1", "2027-03-01", { load: 60 })]);
    expect(before.maxLoad!.load).toBe(100);
    const corrected = exerciseSummary([set("w1", "2027-03-01", { load: 10, amount: 1 }), set("w1", "2027-03-01", { load: 60 })]);
    expect(corrected.maxLoad!.load).toBe(60);
    const invalidated = exerciseSummary([
      set("w1", "2027-03-01", { load: 100, amount: 1, invalid: true }),
      set("w1", "2027-03-01", { load: 60 }),
    ]);
    expect(invalidated.maxLoad!.load).toBe(60);
    expect(invalidated.bestVolume).toEqual([{ unit: "kg", value: 480, day: "2027-03-01", workoutId: "w1" }]);
  });

  it("exercice sans charge : pas de charge maximale, répétitions et volume sans charge", () => {
    const s = exerciseSummary([set("w1", "2027-03-01", { load: null, amount: 10 }), set("w2", "2027-03-03", { load: null, amount: 12 })]);
    expect(s.maxLoad).toBeNull();
    expect(s.repsAtLoad).toEqual([{ kg: null, load: null, loadUnit: "kg", reps: 12, day: "2027-03-03", workoutId: "w2" }]);
    expect(s.bestVolume.map(formatVolume)).toEqual(["12 répétitions sans charge"]);
  });

  it("une série se lit selon l'exercice", () => {
    expect(formatSet({ targetUnit: "reps", amount: 8, load: 62.5, loadUnit: "kg" }, false)).toBe("8 × 62,5 kg");
    expect(formatSet({ targetUnit: "reps", amount: 12, load: null, loadUnit: "kg" }, true)).toBe("12 au poids du corps");
    expect(formatSet({ targetUnit: "reps", amount: 6, load: 10, loadUnit: "lb" }, true)).toBe("6 + 10 lb de lest");
    expect(formatSet({ targetUnit: "seconds", amount: 45, load: null, loadUnit: "kg" }, true)).toBe("45 s");
    expect(formatSet({ targetUnit: "meters", amount: 20, load: 24, loadUnit: "kg" }, false)).toBe("20 m × 24 kg");
  });
});

describe("plan unique 41 : séance suggérée et muscles récents", () => {
  const work = [
    { day: "2027-03-09", name: "A — Poussée", primary: ["chest", "triceps"] as const, secondary: ["shoulders"] as const },
    { day: "2027-03-06", name: "C — Jambes", primary: ["quads"] as const, secondary: [] as const },
  ];
  it("les muscles principaux des deux derniers jours, pas au-delà", () => {
    const recent = recentMuscles(work, "2027-03-10");
    expect([...recent.keys()]).toEqual(["chest", "triceps"]);
    expect(recent.get("chest")).toEqual({ day: "2027-03-09", name: "A — Poussée" });
  });

  it("la rotation explique la séance, l'historique signale ce qui a déjà servi", () => {
    const recent = recentMuscles(work, "2027-03-10");
    const b = explainSuggestion({
      today: "2027-03-10",
      routineName: "B — Tirage",
      kind: "planned",
      lastDone: { name: "A — Poussée", day: "2027-03-09" },
      musclesOfRoutine: ["back", "biceps"],
      recent,
    });
    expect(b).toEqual({ why: "Prévue aujourd'hui : B — Tirage, la suivante après A — Poussée (faite hier).", overlap: null });
    const again = explainSuggestion({
      today: "2027-03-10",
      routineName: "A2 — Poussée",
      kind: "next",
      lastDone: null,
      musclesOfRoutine: ["chest", "back"],
      recent,
    });
    expect(again.why).toBe("Prochaine séance : A2 — Poussée, la première de la rotation.");
    expect(again.overlap).toBe("Déjà travaillé récemment : Pectoraux (hier, A — Poussée).");
  });
});
