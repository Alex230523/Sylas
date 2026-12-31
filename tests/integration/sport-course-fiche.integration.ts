import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { loadCompare } from "@/domains/sport/compare";
import { recentRunRoutes } from "@/domains/sport/run-routes";
import { saveTrack } from "@/domains/sport/treks";
import { loadWorkoutSheet } from "@/domains/sport/workout-sheet";
import { createManualWorkout, updateWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Fiche d'une séance et carte des parcours de course (refonte du 30/12/2026), contre une vraie base.
 * Tracés fictifs, autour d'un point inventé.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const track = (shift: number) =>
  Array.from({ length: 120 }, (_, i) => ({
    lat: 50.5 + shift + i * 0.0003,
    lon: 4.5 + Math.sin(i / 9) * 0.002,
    ele: 80 + (i % 30),
    time: null,
  }));
let first = "";
let second = "";
let gym = "";

beforeAll(async () => {
  db = await createTestDatabase("sport_course_fiche");
  first = await createManualWorkout(
    db.pool,
    { sport: "running", day: "2026-11-02", time: "08:00", durationMinutes: 52, distanceKm: 10 },
    "owner",
  );
  second = await createManualWorkout(
    db.pool,
    { sport: "running", day: "2026-11-09", time: "08:00", durationMinutes: 50, distanceKm: 10.4 },
    "owner",
  );
  gym = await createManualWorkout(db.pool, { sport: "strength", day: "2026-11-10", time: "18:00", durationMinutes: 60 }, "owner");
  await saveTrack(db.pool, keyring, second, track(0), "file");
});
afterAll(async () => {
  await db?.drop();
});

describe("fiche d'une séance", () => {
  it("rassemble le tracé, le profil et la comparaison avec la sortie précédente de même distance", async () => {
    const sheet = (await loadWorkoutSheet(db.pool, keyring, second))!;
    expect(sheet.coordinates!.length).toBeGreaterThan(10);
    expect(sheet.profile!.length).toBeGreaterThan(10);
    expect(sheet.comparison?.previous.id).toBe(first);
    expect(sheet.comparison?.paceDeltaSeconds).toBeLessThan(0);
  });

  it("une séance sans tracé ni précédente comparable reste lisible", async () => {
    expect(await loadWorkoutSheet(db.pool, keyring, first)).toMatchObject({ coordinates: null, profile: null, comparison: null });
    expect(await loadWorkoutSheet(db.pool, keyring, gym)).toMatchObject({ coordinates: null, comparison: null });
  });

  it("une sortie d'une autre distance n'est pas comparée", async () => {
    const long = await createManualWorkout(
      db.pool,
      { sport: "running", day: "2026-11-16", time: "08:00", durationMinutes: 120, distanceKm: 21 },
      "owner",
    );
    expect((await loadWorkoutSheet(db.pool, keyring, long))!.comparison).toBeNull();
  });

  it("la note écrite depuis la fiche est rendue par la fiche", async () => {
    await updateWorkout(db.pool, second, { notes: "Note fictive : jambes légères." }, "owner");
    expect((await loadWorkoutSheet(db.pool, keyring, second))!.workout.notes).toBe("Note fictive : jambes légères.");
  });

  it("une séance inconnue rend null", async () => {
    expect(await loadWorkoutSheet(db.pool, keyring, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("carte des parcours de course", () => {
  it("rend les sorties de course qui ont une trace, allégée, la plus récente d'abord", async () => {
    await saveTrack(db.pool, keyring, first, track(0.01), "file");
    await saveTrack(db.pool, keyring, gym, track(0.02), "file");
    const routes = await recentRunRoutes(db.pool, keyring);
    expect(routes.map((r) => r.id)).toEqual([second, first]);
    expect(routes[0]!.coordinates.length).toBeLessThanOrEqual(200);
    expect(routes[0]!.day).toBe("2026-11-09");
  });

  it("passe une trace illisible sans faire tomber la carte", async () => {
    const other = parseKeyring(`test:${generateKey()}`);
    expect(await recentRunRoutes(db.pool, other)).toEqual([]);
  });
});

describe("comparer deux séances au choix", () => {
  it("rend les deux séances et propose les autres du même sport, sans la séance elle-même ni la salle", async () => {
    const data = (await loadCompare(db.pool, second, first))!;
    expect([data.a.id, data.b?.id]).toEqual([second, first]);
    const ids = data.choices.map((c) => c.id);
    expect(ids).toContain(first);
    expect(ids).not.toContain(second);
    expect(ids).not.toContain(gym);
  });

  it("sans seconde séance, avec elle-même ou avec un identifiant illisible : pas de comparaison, mais les choix", async () => {
    for (const b of [null, second, "pas-un-identifiant"]) {
      const data = (await loadCompare(db.pool, second, b))!;
      expect(data.b).toBeNull();
      expect(data.choices.length).toBeGreaterThan(0);
    }
    expect(await loadCompare(db.pool, "pas-un-identifiant", first)).toBeNull();
  });
});
