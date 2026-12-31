import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { addDays, localDate, zonedTimeToInstant } from "@/lib/time";
import { importActivityFile } from "@/domains/sport/activity-files";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import { parseGpx } from "@/domains/sport/tracks";
import { observedMaxHr, readDetail, saveDetail } from "@/domains/sport/workout-detail";
import { loadWorkoutSheet } from "@/domains/sport/workout-sheet";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { gpxTrack } from "../support/gpx";

/**
 * Détail d'une séance gardé à l'import (31/12/2026) : allure au kilomètre et cardio, depuis un fichier ou
 * depuis Apple Santé ; chiffré ; rempli après coup quand le fichier est redéposé. Traces FICTIVES.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const start = zonedTimeToInstant(addDays(today, -3), "07:30");
const file = (name: string, text: string) => ({ name, bytes: Buffer.from(text) });
const hae = (d: Date) => `${d.toISOString().slice(0, 19).replace("T", " ")} +0000`;
let run = "";

beforeAll(async () => {
  db = await createTestDatabase("sport_detail_seances");
});
afterAll(async () => {
  await db?.drop();
});

describe("depuis un fichier", () => {
  it("garde l'allure de chaque kilomètre et le cardio, chiffrés, sans aucune position", async () => {
    // 61 points, 100 m et 30 s entre deux : 6 km à 5:00 /km, 148 battements.
    const result = await importActivityFile(db.pool, keyring, file("sortie.gpx", gpxTrack(start, 61, { hr: 148 })), "owner");
    run = result.workoutId;
    const detail = (await readDetail(db.pool, keyring, run))!;
    expect(detail.splits).toHaveLength(6);
    for (const s of detail.splits) {
      expect(s.seconds).toBeGreaterThan(290);
      expect(s.seconds).toBeLessThan(310);
      expect(s.hr).toBe(148);
    }
    expect(detail.hr!.reduce((a, b) => a + b, 0)).toBeGreaterThan(1700);
    const row = (
      await db.pool.query<{ detail_enc: string; split_count: number; has_hr: boolean; source: string }>(
        `SELECT detail_enc, split_count, has_hr, source FROM workout_details WHERE workout_item_id = $1`,
        [run],
      )
    ).rows[0]!;
    expect(row).toMatchObject({ split_count: 6, has_hr: true, source: "file" });
    expect(row.detail_enc).not.toMatch(/splits|seconds/);
    expect(JSON.stringify(detail)).not.toMatch(/50\.8|4\.35|lat|lon/);
  });

  it("la fiche rend le détail et la fréquence maximale observée", async () => {
    expect(await observedMaxHr(db.pool)).toBeNull();
    await db.pool.query(`UPDATE workouts SET max_hr = 186, avg_hr = 148 WHERE item_id = $1`, [run]);
    const sheet = (await loadWorkoutSheet(db.pool, keyring, run))!;
    expect(sheet.detail?.splits).toHaveLength(6);
    expect(sheet.maxHr).toBe(186);
  });

  it("une sortie importée avant ce lot reçoit son détail quand le fichier est redéposé, sans rien doubler", async () => {
    await db.pool.query(`DELETE FROM workout_details WHERE workout_item_id = $1`, [run]);
    expect((await loadWorkoutSheet(db.pool, keyring, run))!.detail).toBeNull();
    const again = await importActivityFile(db.pool, keyring, file("sortie.gpx", gpxTrack(start, 61, { hr: 148 })), "owner");
    expect(again).toMatchObject({ outcome: "updated", workoutId: run, track: false });
    expect((await readDetail(db.pool, keyring, run))!.splits).toHaveLength(6);
    expect((await db.pool.query(`SELECT 1 FROM workouts`)).rowCount).toBe(1);
  });

  it("un détail avec cardio n'est pas remplacé par un détail sans ; l'inverse le complète", async () => {
    const points = parseGpx(gpxTrack(start, 61));
    expect(await saveDetail(db.pool, keyring, run, points, [], "file")).toBe(false);
    expect((await readDetail(db.pool, keyring, run))!.hr).not.toBeNull();
    await db.pool.query(`DELETE FROM workout_details WHERE workout_item_id = $1`, [run]);
    expect(await saveDetail(db.pool, keyring, run, points, [], "file")).toBe(true);
    expect((await readDetail(db.pool, keyring, run))!.hr).toBeNull();
    expect(await saveDetail(db.pool, keyring, run, parseGpx(gpxTrack(start, 61, { hr: 150 })), [], "file")).toBe(true);
    expect((await readDetail(db.pool, keyring, run))!.splits[0]!.hr).toBe(150);
  });

  it("un détail illisible (autre clé) ne fait pas tomber la fiche", async () => {
    const other = parseKeyring(`test:${generateKey()}`);
    expect(await readDetail(db.pool, other, run)).toBeNull();
  });
});

describe("depuis Apple Santé", () => {
  it("la route horodatée et les mesures de cardio de la montre donnent l'allure et le cardio", async () => {
    const at = zonedTimeToInstant(addDays(today, -1), "18:00");
    const route = Array.from({ length: 41 }, (_, i) => ({
      latitude: 50.5 + (i * 100) / 111_195,
      longitude: 4.5,
      altitude: 60,
      timestamp: hae(new Date(at.getTime() + i * 30_000)),
    }));
    const heartRateData = Array.from({ length: 20 }, (_, i) => ({ date: hae(new Date(at.getTime() + i * 60_000)), Avg: 150 + (i % 3) }));
    await ingestHealthExport(db.pool, keyring, {
      data: {
        workouts: [
          {
            id: "hae-detail-1",
            name: "Outdoor Run",
            start: hae(at),
            end: hae(new Date(at.getTime() + 20 * 60_000)),
            duration: 1200,
            route,
            heartRateData,
          },
        ],
      },
    });
    const id = (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM workouts WHERE health_workout_id = 'hae-detail-1'`)).rows[0]!
      .item_id;
    const detail = (await readDetail(db.pool, keyring, id))!;
    expect(detail.splits).toHaveLength(4);
    expect(detail.splits[0]!.hr).toBeGreaterThanOrEqual(150);
    expect(detail.splits[0]!.hr).toBeLessThanOrEqual(152);
    expect(detail.hr).not.toBeNull();
    const source = (await db.pool.query<{ source: string }>(`SELECT source FROM workout_details WHERE workout_item_id = $1`, [id]))
      .rows[0]!;
    expect(source.source).toBe("apple_health");
  });

  it("renvoyée sans route ni cardio, la séance garde son détail", async () => {
    const at = zonedTimeToInstant(addDays(today, -1), "18:00");
    await ingestHealthExport(db.pool, keyring, {
      data: {
        workouts: [
          { id: "hae-detail-1", name: "Outdoor Run", start: hae(at), end: hae(new Date(at.getTime() + 20 * 60_000)), duration: 1200 },
        ],
      },
    });
    expect((await db.pool.query(`SELECT 1 FROM workout_details`)).rowCount).toBe(2);
  });
});
