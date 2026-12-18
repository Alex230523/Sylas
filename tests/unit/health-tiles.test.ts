import { describe, expect, it } from "vitest";
import { HEALTH_TILES, healthFrom, healthTile, healthTiles } from "@/lib/health-tiles";
import { addDays } from "@/lib/time";

/** Plan unique 12 : la grille « Santé générale », sans base ni navigateur (valeurs fictives). */
const today = "2026-12-18"; // un vendredi
const spec = (kind: (typeof HEALTH_TILES)[number]["kind"]) => HEALTH_TILES.find((t) => t.kind === kind)!;

describe("healthTile", () => {
  it("fait la moyenne de la semaine en cours et la compare à la semaine d'avant", () => {
    const points = [
      { day: addDays(today, -9), value: 60 },
      { day: addDays(today, -8), value: 62 },
      { day: addDays(today, -1), value: 57 },
      { day: today, value: 59 },
    ];
    const tile = healthTile(spec("resting_hr"), points, today, "semaine");
    expect(tile.points).toHaveLength(8);
    expect(tile.value).toBe(58);
    expect(tile.delta).toBe(-3);
    expect(tile.from).toBeNull();
    expect(tile.gaps).toBe(6);
  });

  it("garde la dernière valeur pour le poids et la VO2 max", () => {
    const points = [
      { day: "2026-12-02", value: 74.6 },
      { day: "2026-12-15", value: 74.2 },
      { day: "2026-11-10", value: 75.1 },
    ].sort((a, b) => a.day.localeCompare(b.day));
    const tile = healthTile(spec("weight"), points, today, "mois");
    expect(tile.value).toBe(74.2);
    expect(tile.delta).toBe(-0.9);
  });

  it("série incomplète : la dernière période mesurée, dite, et rien à comparer", () => {
    const tile = healthTile(spec("vo2max"), [{ day: "2026-10-03", value: 46.8 }], today, "mois");
    expect(tile.value).toBe(46.8);
    expect(tile.from).toBe("oct.");
    expect(tile.delta).toBeNull();
    expect(tile.points.at(-1)!.value).toBeNull();
  });

  it("sans aucune mesure : tout est vide, aucune valeur inventée", () => {
    const tiles = healthTiles({}, today, "annee");
    expect(tiles.map((t) => t.kind)).toEqual(["vo2max", "sleep", "resting_hr", "hrv", "steps", "weight"]);
    expect(tiles.every((t) => t.value === null && t.delta === null && t.gaps === 5)).toBe(true);
  });

  it("ignore une mesure datée après aujourd'hui, et lit cinq années pleines", () => {
    const tile = healthTile(spec("steps"), [{ day: addDays(today, 1), value: 9000 }], today, "semaine");
    expect(tile.value).toBeNull();
    expect(healthFrom(today)).toBe("2022-01-01");
  });
});
