import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { addDays, localDate, zonedTimeToInstant } from "@/lib/time";
import { runAction } from "@/actions/run";
import { importActivityFile } from "@/domains/sport/activity-files";
import { readTrack } from "@/domains/sport/treks";
import { createManualWorkout, getWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { gpxTrack } from "../support/gpx";

/**
 * Importer des courses (29/12/2026) : un fichier d'activité crée la sortie avec sa trace, complète une séance
 * déjà là sans la doubler, et se rejoue sans rien créer. Traces FICTIVES.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const day = (n: number) => addDays(today, -n);
const file = (name: string, text: string) => ({ name, bytes: Buffer.from(text) });
const count = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM workouts`)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase("sport_import_fichier");
});

afterAll(async () => {
  await db?.drop();
});

describe("fichier d'une sortie", () => {
  const start = zonedTimeToInstant(day(2), "07:30");

  it("crée la sortie : distance, durée, trace chiffrée, et l'événement « séance enregistrée »", async () => {
    const result = await importActivityFile(db.pool, keyring, file("sortie.gpx", gpxTrack(start, 61)), "owner");
    expect(result).toMatchObject({ outcome: "created", sport: "running", track: true });
    // 60 segments d'environ 100 m.
    expect(result.distanceM).toBeGreaterThan(5800);
    expect(result.distanceM).toBeLessThan(6200);
    const workout = (await getWorkout(db.pool, result.workoutId))!;
    expect(workout).toMatchObject({ source: "file", status: "done", durationSeconds: 1800 });
    expect((await readTrack(db.pool, keyring, result.workoutId))!.length).toBeGreaterThanOrEqual(2);
    const events = await listEvents(db.pool, { itemId: result.workoutId });
    expect(events.map((e) => e.type).sort()).toContain("sport.workout_recorded");
    // Ni nom de fichier ni lieu dans les événements.
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/sortie\.gpx|50\.8/);
  });

  it("rejoué, même compressé : rien n'est doublé", async () => {
    const before = await count();
    const again = await importActivityFile(db.pool, keyring, { name: "sortie.gpx.gz", bytes: gzipSync(gpxTrack(start, 61)) }, "owner");
    expect(again).toMatchObject({ outcome: "updated", track: false });
    expect(await count()).toBe(before);
  });

  it("complète une séance déjà là (saisie ou Apple Santé) : elle garde ses chiffres et reçoit la trace", async () => {
    const manual = await createManualWorkout(
      db.pool,
      { sport: "running", day: day(1), time: "18:00", durationMinutes: 50, distanceKm: 9 },
      "owner",
    );
    const before = await count();
    const result = await importActivityFile(db.pool, keyring, file("soir.gpx", gpxTrack(zonedTimeToInstant(day(1), "18:06"), 40)), "owner");
    expect(result).toMatchObject({ outcome: "merged", workoutId: manual, track: true });
    expect(await count()).toBe(before);
    expect(await getWorkout(db.pool, manual)).toMatchObject({ source: "manual", distanceM: 9000, durationSeconds: 3000 });
  });

  it("un autre sport à la même heure n'est pas un doublon", async () => {
    const before = await count();
    const result = await importActivityFile(
      db.pool,
      keyring,
      { ...file("velo.gpx", gpxTrack(zonedTimeToInstant(day(1), "18:02"), 30)), sport: "cycling" },
      "owner",
    );
    expect(result.outcome).toBe("created");
    expect(await count()).toBe(before + 1);
  });

  it("refuse avec une raison : mauvais format, illisible, sans trace, sans heure, date impossible", async () => {
    const refuse = (name: string, text: string) => importActivityFile(db.pool, keyring, file(name, text), "owner");
    await expect(refuse("notes.txt", "bonjour")).rejects.toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining(".gpx") });
    await expect(refuse("vide.gpx", "<gpx></gpx>")).rejects.toMatchObject({ message: "ce fichier ne contient pas de trace" });
    await expect(refuse("sans-heure.gpx", gpxTrack(start, 10, { time: false }))).rejects.toMatchObject({
      message: expect.stringContaining("n'a pas d'heure"),
    });
    await expect(refuse("futur.gpx", gpxTrack(zonedTimeToInstant(addDays(today, 5), "08:00"), 10))).rejects.toMatchObject({
      message: expect.stringContaining("pas plausible"),
    });
    await expect(refuse("casse.fit", "pas un fichier fit")).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("par l'action : Alex seul, un agent est refusé", async () => {
    const input = file("matin.gpx", gpxTrack(zonedTimeToInstant(day(3), "06:45"), 20));
    const services = { keyring: () => keyring };
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "sport.activity.import_file", input, {}, services),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const result = await runAction(db.pool, { kind: "owner" }, "sport.activity.import_file", input, {}, services);
    expect(result.outcome).toBe("created");
  });
});
