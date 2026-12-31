import { describe, expect, it } from "vitest";
import { compareRows, compareSentence } from "@/domains/sport/compare";
import type { Workout } from "@/domains/sport/workouts";

const workout = (more: Partial<Workout>): Workout =>
  ({
    id: "a",
    title: "Sortie fictive",
    sport: "running",
    status: "done",
    startedAt: new Date("2026-12-01T07:00:00Z"),
    durationSeconds: 3000,
    distanceM: 10000,
    avgHr: null,
    maxHr: null,
    elevationGainM: null,
    activeKcal: null,
    feeling: null,
    ...more,
  }) as Workout;

describe("comparer deux séances", () => {
  const a = workout({ durationSeconds: 3000, distanceM: 10000, avgHr: 148, elevationGainM: 80, feeling: 4 });
  const b = workout({ id: "b", durationSeconds: 3180, distanceM: 10200, avgHr: 152, elevationGainM: 60 });

  it("met les chiffres côte à côte avec l'écart de la première sur la seconde", () => {
    const rows = Object.fromEntries(compareRows(a, b).map((r) => [r.label, r]));
    expect(rows.Distance).toMatchObject({ a: "10,0 km", b: "10,2 km", delta: "− 0,2 km" });
    expect(rows.Temps!.delta).toBe("− 3 min");
    expect(rows.Allure).toMatchObject({ a: "5:00 /km", b: "5:12 /km", delta: "12 s de moins au km" });
    expect(rows["Cardio moyen"]!.delta).toBe("− 4 bpm");
    expect(rows["Dénivelé"]!.delta).toBe("+ 20 m");
    expect(rows.Ressenti).toMatchObject({ a: "Bonne", b: "—", delta: "" });
  });

  it("n'écrit pas de ligne pour une mesure absente des deux côtés", () => {
    const labels = compareRows(a, b).map((r) => r.label);
    expect(labels).not.toContain("Énergie");
    expect(labels).not.toContain("Cardio maximal");
  });

  it("résume en une phrase, sans jugement", () => {
    expect(compareSentence(a, b)).toBe("La première, face à la seconde : 12 s de moins au kilomètre, 4 battements de moins par minute.");
    expect(compareSentence(a, workout({ id: "c" }))).toBe("La première, face à la seconde : même allure.");
    expect(compareSentence(workout({ durationSeconds: null }), b)).toBeNull();
  });

  it("deux sports différents : pas d'écart d'allure", () => {
    const ride = workout({ id: "v", sport: "cycling", durationSeconds: 3600, distanceM: 30000 });
    expect(compareSentence(a, ride)).toMatch(/^Deux sports différents/);
    expect(compareRows(a, ride).find((r) => r.label === "Allure")?.delta ?? "").toBe("");
  });
});
