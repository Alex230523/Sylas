import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createPerson } from "@/domains/crm/people";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import type { StravaArchiveActivity } from "@/domains/sport/strava-archive";
import type { TrackPoint } from "@/domains/sport/tracks";
import { groupTrek, importStravaArchive, listTreks, readTrack, setCompanions, splitTrek } from "@/domains/sport/treks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Section Trek sur une vraie base : import de l'archive Strava (rejouable,
 * rapproché d'Apple Santé), trace chiffrée, treks de plusieurs jours,
 * compagnons, route envoyée par Apple Santé. Lieux et noms fictifs.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);

beforeAll(async () => {
  db = await createTestDatabase("treks");
});
afterAll(async () => {
  await db?.drop();
});

const track = (lat: number, lon: number, n = 50): TrackPoint[] =>
  Array.from({ length: n }, (_, i) => ({ lat: lat + i * 0.001, lon: lon + (i % 5) * 0.0004, ele: 300 + i, time: null }));

const activity = (id: string, startedAt: string, extra: Partial<StravaArchiveActivity> = {}): StravaArchiveActivity => ({
  stravaId: id,
  name: `Étape fictive ${id}`,
  type: "Hike",
  sport: "hiking",
  description: null,
  startedAt: new Date(startedAt),
  elapsedSeconds: 6 * 3600,
  movingSeconds: 5 * 3600,
  distanceM: 18_000,
  elevationGainM: 650,
  calories: 1200,
  temperatureC: 14.5,
  filename: `activities/${id}.gpx`,
  ...extra,
});

describe("archive Strava", () => {
  it("importe les randonnées et leur trace, chiffrée en base", async () => {
    const result = await importStravaArchive(
      db.pool,
      keyring,
      [
        { activity: activity("1001", "2024-05-04T07:00:00Z"), points: track(50.1, 5.6) },
        { activity: activity("1002", "2024-05-05T07:30:00Z"), points: track(50.15, 5.62) },
        { activity: activity("1003", "2024-05-06T08:00:00Z", { distanceM: null }), points: track(50.2, 5.64) },
      ],
      "owner",
    );
    expect(result).toEqual({ created: 3, updated: 0, merged: 0, tracks: 3 });
    const raw = (await db.pool.query<{ points_enc: string }>(`SELECT points_enc FROM workout_tracks LIMIT 1`)).rows[0]!.points_enc;
    expect(raw).not.toContain("50.1");
    const id = (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM workouts WHERE strava_activity_id = '1003'`)).rows[0]!
      .item_id;
    // Sans distance dans le CSV, celle de la trace.
    const distance = (await db.pool.query<{ distance_m: number }>(`SELECT distance_m FROM workouts WHERE item_id = $1`, [id])).rows[0]!
      .distance_m;
    expect(distance).toBeGreaterThan(4000);
    expect((await readTrack(db.pool, keyring, id))!.length).toBeGreaterThan(1);
    const events = await listEvents(db.pool, { type: "sport.strava_archive_imported" });
    expect(events[0]!.payload).toEqual({ created: 3, updated: 0, merged: 0, tracks: 3 });
  });

  it("rejoue sans doubler, et rapproche une randonnée déjà venue d'Apple Santé", async () => {
    await ingestHealthExport(db.pool, keyring, {
      data: { workouts: [{ id: "hae-1", name: "Hiking", start: "2024-06-01 09:05:00 +0000", end: "2024-06-01 13:00:00 +0000" }] },
    });
    const result = await importStravaArchive(
      db.pool,
      keyring,
      [
        { activity: activity("1001", "2024-05-04T07:00:00Z", { calories: 1300 }), points: track(50.1, 5.6) },
        { activity: activity("2001", "2024-06-01T09:00:00Z"), points: track(50.3, 5.7) },
      ],
      "owner",
    );
    expect(result).toEqual({ created: 0, updated: 1, merged: 1, tracks: 1 });
    const twin = (
      await db.pool.query<{ source: string; strava_activity_id: string; temperature_c: string }>(
        `SELECT source, strava_activity_id, temperature_c::text FROM workouts WHERE health_workout_id = 'hae-1'`,
      )
    ).rows[0]!;
    expect(twin).toEqual({ source: "apple_health", strava_activity_id: "2001", temperature_c: "14.5" });
  });
});

describe("treks de plusieurs jours", () => {
  it("regroupe trois jours, compte les nuits et pose les compagnons", async () => {
    const ids = (
      await db.pool.query<{ item_id: string }>(
        `SELECT item_id FROM workouts WHERE strava_activity_id IN ('1001','1002','1003') ORDER BY started_at`,
      )
    ).rows.map((r) => r.item_id);
    const { id } = await groupTrek(db.pool, { workoutIds: [ids[2]!, ids[0]!, ids[1]!], title: "Traversée fictive" }, "owner");
    const lea = await createPerson(db.pool, { givenName: "Léa", familyName: "Exemple" }, "owner");
    const tom = await createPerson(db.pool, { givenName: "Tom", familyName: "Exemple" }, "owner");
    await setCompanions(db.pool, id, [lea.id, tom.id], "owner");
    await setCompanions(db.pool, id, [tom.id], "owner");

    const treks = await listTreks(db.pool, keyring);
    const trek = treks.find((t) => t.id === id)!;
    expect(trek).toMatchObject({ multiDay: true, title: "Traversée fictive", firstDay: "2024-05-04", lastDay: "2024-05-06", nights: 2 });
    expect(trek.days.map((d) => d.workoutId)).toEqual(ids);
    expect(trek.days[0]!.line.length).toBeGreaterThan(1);
    // Le point le plus haut vient de la trace chiffrée (altitudes fictives de 300 à 349 m).
    expect(trek.days[0]!.maxEleM).toBe(349);
    expect(trek.maxEleM).toBe(349);
    expect(trek.companions.map((c) => c.name)).toEqual(["Tom Exemple"]);
    expect(trek.kcal).toBe(1300 + 1200 + 1200);
    // Les jours du trek ne paraissent pas une seconde fois comme randonnées seules.
    expect(treks.filter((t) => t.days.some((d) => ids.includes(d.workoutId)))).toHaveLength(1);
  });

  it("agrandit un trek existant plutôt que d'en créer un autre, puis le sépare", async () => {
    const [trekId] = (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM treks`)).rows.map((r) => r.item_id);
    const all = (
      await db.pool.query<{ item_id: string }>(`SELECT item_id FROM workouts WHERE sport = 'hiking' ORDER BY started_at`)
    ).rows.map((r) => r.item_id);
    const { id } = await groupTrek(db.pool, { workoutIds: all }, "owner");
    expect(id).toBe(trekId);
    expect((await db.pool.query(`SELECT 1 FROM trek_days WHERE trek_item_id = $1`, [id])).rowCount).toBe(4);

    await splitTrek(db.pool, id, "owner");
    expect((await db.pool.query(`SELECT 1 FROM trek_days`)).rowCount).toBe(0);
    const archived = (
      await db.pool.query<{ archived: boolean }>(`SELECT archived_at IS NOT NULL AS archived FROM items WHERE id = $1`, [id])
    ).rows[0]!;
    expect(archived.archived).toBe(true);
    expect((await listTreks(db.pool, keyring)).every((t) => !t.multiDay)).toBe(true);
  });

  it("refuse une fiche qui n'est pas une personne comme compagnon", async () => {
    const [workout] = (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM workouts LIMIT 1`)).rows;
    await expect(setCompanions(db.pool, workout!.item_id, [workout!.item_id], "owner")).rejects.toThrow(/personne/);
  });
});

describe("Apple Santé", () => {
  it("garde la route et la température d'une randonnée envoyée avec sa route", async () => {
    await ingestHealthExport(db.pool, keyring, {
      data: {
        workouts: [
          {
            id: "hae-route",
            name: "Hiking",
            start: "2024-08-10 08:00:00 +0200",
            end: "2024-08-10 11:00:00 +0200",
            temperature: { qty: 22.4, units: "degC" },
            route: track(46.5, 7.9, 30).map((p) => ({ latitude: p.lat, longitude: p.lon, altitude: p.ele })),
          },
        ],
      },
    });
    const row = (
      await db.pool.query<{ item_id: string; temperature_c: string }>(
        `SELECT item_id, temperature_c::text FROM workouts WHERE health_workout_id = 'hae-route'`,
      )
    ).rows[0]!;
    expect(row.temperature_c).toBe("22.4");
    expect((await readTrack(db.pool, keyring, row.item_id))!.length).toBeGreaterThan(1);
  });
});
