import { describe, expect, it } from "vitest";
import { compareRows, compareSentence, compareSplits, splitSentence } from "@/domains/sport/compare";
import type { Split } from "@/domains/sport/splits";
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

describe("kilomètre par kilomètre", () => {
  const splits = (seconds: number[], lastMeters = 1000): Split[] =>
    seconds.map((s, i) => ({ km: i + 1, meters: i === seconds.length - 1 ? lastMeters : 1000, seconds: s, hr: 150 + i, gain: null }));

  it("compare les kilomètres entiers communs, dans l'ordre, et compte qui est devant", () => {
    const c = compareSplits(splits([300, 290, 310, 305]), splits([310, 291, 300, 200], 600))!;
    // La seconde n'a que trois kilomètres entiers : la comparaison s'arrête là.
    expect(c.rows.map((r) => [r.km, r.delta])).toEqual([
      [1, -10],
      [2, -1],
      [3, 10],
    ]);
    expect(c).toMatchObject({ faster: 1, slower: 1, even: 1, kmA: 4, kmB: 3 });
    expect(c.rows[0]).toMatchObject({ hrA: 150, hrB: 150 });
    expect(splitSentence(c)).toBe(
      "La première est plus rapide sur 1, plus lente sur 1, au même rythme sur 1, sur 3 kilomètres comparés. La plus longue des deux continue au-delà.",
    );
  });

  it("deux séances au même rythme le disent simplement", () => {
    expect(splitSentence(compareSplits(splits([300, 300]), splits([301, 299]))!)).toBe("Au même rythme sur les 2 kilomètres comparés.");
  });

  it("rien sans détail d'un côté, ou sans kilomètre entier", () => {
    expect(compareSplits(null, splits([300]))).toBeNull();
    expect(compareSplits(splits([120], 400), splits([300, 300]))).toBeNull();
  });
});
