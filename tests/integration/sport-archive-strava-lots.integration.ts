import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAction } from "@/actions/registry";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { addDays, localDate, zonedTimeToInstant } from "@/lib/time";
import { readTrack } from "@/domains/sport/treks";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { gpxTrack } from "../support/gpx";

/**
 * L'archive Strava déposée dans la page (31/12/2026) : un lot d'activités, chacune avec le fichier de sa trace,
 * comme le navigateur l'envoie. Traces FICTIVES.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const options = { keyring: () => keyring };
const owner = { kind: "owner" } as const;
const start = zonedTimeToInstant(addDays(localDate(), -5), "07:30");
const activity = (stravaId: string, type: string, at: Date) => ({
  stravaId,
  name: `Sortie fictive ${stravaId}`,
  type,
  description: null,
  startedAt: at.toISOString(),
  elapsedSeconds: 1800,
  movingSeconds: 1750,
  distanceM: 6000,
  elevationGainM: 40,
  calories: 420,
  temperatureC: 12,
});
const gpx = (at: Date) => ({ name: "1.gpx.gz", data: gzipSync(Buffer.from(gpxTrack(at, 61))).toString("base64") });
const send = (entries: unknown[]) => runAction(db.pool, owner, "sport.strava_archive.import", { entries } as never, {}, options);
const rows = async () =>
  (
    await db.pool.query<{ item_id: string; sport: string; strava_activity_id: string }>(
      "SELECT item_id, sport, strava_activity_id FROM workouts ORDER BY started_at",
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDatabase("sport_archive_strava_lots");
});
afterAll(async () => {
  await db?.drop();
});

describe("lot de l'archive Strava", () => {
  it("crée les activités, garde les traces, et tire le sport du type Strava", async () => {
    const later = new Date(start.getTime() + 86_400_000);
    const result = await send([
      { activity: activity("101", "Run", start), file: gpx(start) },
      { activity: activity("102", "Hike", later), file: null },
    ]);
    expect(result).toEqual({ created: 2, updated: 0, merged: 0, tracks: 1, unreadable: 0 });
    const saved = await rows();
    expect(saved.map((r) => [r.sport, r.strava_activity_id])).toEqual([
      ["running", "101"],
      ["hiking", "102"],
    ]);
    expect((await readTrack(db.pool, keyring, saved[0]!.item_id))!.length).toBeGreaterThanOrEqual(2);
  });

  it("rejoué : rien n'est doublé ; une trace illisible est comptée sans bloquer l'activité", async () => {
    const other = new Date(start.getTime() + 2 * 86_400_000);
    const result = await send([
      { activity: activity("101", "Run", start), file: gpx(start) },
      { activity: activity("103", "Run", other), file: { name: "3.gpx", data: Buffer.from("pas une trace").toString("base64") } },
    ]);
    expect(result).toEqual({ created: 1, updated: 1, merged: 0, tracks: 0, unreadable: 1 });
    expect((await rows()).length).toBe(3);
  });

  it("refuse un lot mal formé, un fichier qui n'est pas une trace, et reste fermé aux agents", async () => {
    // Le schéma refuse avant toute écriture (la route en fait une erreur 400).
    await expect(send([])).rejects.toThrow();
    await expect(send([{ activity: { ...activity("104", "Run", start), stravaId: "abc" }, file: null }])).rejects.toThrow();
    await expect(send([{ activity: activity("105", "Run", start), file: { name: "photo.jpg", data: "AAAA" } }])).rejects.toThrow();
    expect((await rows()).length).toBe(3);
    expect(getAction("sport.strava_archive.import").agents).toBe("forbidden");
  });
});
