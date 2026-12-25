import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { setModuleEnabled } from "@/lib/modules/settings";
import { saveTrack } from "@/domains/sport/treks";
import { createManualWorkout, dismissWorkout, removeWorkout } from "@/domains/sport/workouts";
import { tripImported, tripSport } from "@/domains/travel/trip-sources";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Sport pendant un voyage, lot 16, contre une vraie base : les séances faites entre le premier et le dernier jour
 * (heure de Bruxelles), rien quand le module Sport est éteint, rien d'écrit. Voyage et séances fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const me = "owner";
const keyring = parseKeyring(`test:${generateKey()}`);
let tripId = "";
const trip = () => ({ id: tripId, startsOn: "2025-09-15", endsOn: "2025-09-18" });
const run = (day: string, time: string, extra: Record<string, unknown> = {}) =>
  createManualWorkout(
    db.pool,
    { sport: "running", activityName: "Sortie fictive", day, time, durationMinutes: 30, distanceKm: 5, ...extra },
    me,
  );

beforeAll(async () => {
  db = await createTestDatabase("atlas_trip_sources");
  tripId = (
    await runAction(db.pool, owner, "travel.trip.create", { title: "Escale fictive", startsOn: "2025-09-15", endsOn: "2025-09-18" })
  ).id;
});
afterAll(async () => {
  await db?.drop();
});

describe("sport pendant le voyage", () => {
  it("aucune séance : prêt, liste vide", async () => {
    expect(await tripSport(db.pool, trip(), "2026-12-25")).toMatchObject({
      state: "ready",
      from: "2025-09-15",
      to: "2025-09-18",
      workouts: [],
    });
  });

  it("garde les séances du premier au dernier jour compris, à l'heure de Bruxelles", async () => {
    await run("2025-09-14", "23:50"); // la veille au soir : dehors
    const first = await run("2025-09-15", "00:10"); // juste après minuit à Bruxelles (22 h 10 UTC la veille)
    const last = await run("2025-09-18", "23:40", { sport: "hiking", distanceKm: 12, durationMinutes: 240 });
    await run("2025-09-19", "00:05"); // le lendemain du retour : dehors
    const sport = await tripSport(db.pool, trip(), "2026-12-25");
    if (sport.state !== "ready") throw new Error("le sport devrait être prêt");
    expect(sport.workouts.map((w) => [w.id, w.day, w.sport])).toEqual([
      [first, "2025-09-15", "running"],
      [last, "2025-09-18", "hiking"],
    ]);
    expect(sport.totals).toMatchObject({ count: 2, days: 2, durationSeconds: 270 * 60, distanceM: 17_000 });
  });

  it("dit si une séance a une trace, sans jamais la lire", async () => {
    const sport = await tripSport(db.pool, trip(), "2026-12-25");
    if (sport.state !== "ready") throw new Error("le sport devrait être prêt");
    const hike = sport.workouts[1]!;
    expect(hike.hasTrack).toBe(false);
    await saveTrack(
      db.pool,
      keyring,
      hike.id,
      Array.from({ length: 20 }, (_, i) => ({
        lat: 35.5 + i * 0.001,
        lon: -5.3,
        ele: 100 + i,
        time: new Date(1_758_000_000_000 + i * 60_000),
      })),
      "apple_health",
    );
    const again = await tripSport(db.pool, trip(), "2026-12-25");
    if (again.state !== "ready") throw new Error("le sport devrait être prêt");
    expect(again.workouts[1]).toMatchObject({ hasTrack: true });
    expect(JSON.stringify(again)).not.toContain("35.5");
  });

  it("laisse de côté une séance écartée ou retirée", async () => {
    const dismissed = await run("2025-09-16", "08:00");
    await db.pool.query(`UPDATE workouts SET status = 'pending' WHERE item_id = $1`, [dismissed]);
    await dismissWorkout(db.pool, dismissed, me);
    const removed = await run("2025-09-16", "09:00");
    await removeWorkout(db.pool, removed, me);
    const sport = await tripSport(db.pool, trip(), "2026-12-25");
    if (sport.state !== "ready") throw new Error("le sport devrait être prêt");
    expect(sport.workouts).toHaveLength(2);
  });

  it("pendant le voyage, s'arrête à aujourd'hui ; avant le départ ou sans dates, rien à rapprocher", async () => {
    expect(await tripSport(db.pool, trip(), "2025-09-16")).toMatchObject({ state: "ready", to: "2025-09-16", totals: { count: 1 } });
    expect(await tripSport(db.pool, trip(), "2025-09-01")).toEqual({ state: "not_started" });
    expect(await tripSport(db.pool, { id: tripId, startsOn: null, endsOn: null }, "2026-12-25")).toEqual({ state: "not_started" });
  });

  it("ne lit rien et n'écrit rien : aucun événement de plus", async () => {
    const before = (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n;
    await tripSport(db.pool, trip(), "2026-12-25");
    expect((await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n).toBe(before);
  });

  it("module Sport éteint : aucune séance n'est lue", async () => {
    await setModuleEnabled(db.pool, "sport", false, me);
    expect(await tripSport(db.pool, trip(), "2026-12-25")).toEqual({ state: "off" });
    await setModuleEnabled(db.pool, "sport", true, me);
  });
});

describe("provenance d'un voyage", () => {
  it("un voyage saisi ne vient pas d'un export ; un voyage importé, si", async () => {
    expect(await tripImported(db.pool, tripId)).toBe(false);
    const HEADER =
      "Name,Trip Name,Start Date,End Date,Nights,ISO Code,Local Country,State Short Name,State Long Name,Latitude,Longitude,Distance From Home (in meters),Description";
    const text = [
      HEADER,
      "",
      '"Rive → Quai","","2024-03-01 00:00:00 +0000","04 Mar 2024","","","","","","","","",""',
      '"Rive Fictive","","01 Mar 2024","04 Mar 2024","3","PT","Portugal","","","37.1","-8.6","1000.5",""',
      "",
    ].join("\n");
    await runAction(db.pool, owner, "travel.import.apply", { files: [{ name: "userTrips.csv", text }] });
    const imported = (await db.pool.query<{ id: string }>(`SELECT item_id::text AS id FROM trips WHERE starts_on = '2024-03-01'`)).rows[0]!
      .id;
    expect(await tripImported(db.pool, imported)).toBe(true);
  });
});
