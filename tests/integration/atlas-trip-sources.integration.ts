import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { setModuleEnabled } from "@/lib/modules/settings";
import { saveTrack } from "@/domains/sport/treks";
import { createManualWorkout, dismissWorkout, removeWorkout } from "@/domains/sport/workouts";
import { loadStatsExtras } from "@/domains/travel/stats-store";
import { allTripsSport, tripImported, tripSport } from "@/domains/travel/trip-sources";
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

describe("une séance sur place ou non (la trace comparée aux étapes)", () => {
  // La randonnée du 18 a une trace autour de (35,50 ; −5,30). L'autre séance n'en a pas.
  const near = { name: "Étape proche fictive", latitude: 35.55, longitude: -5.3 };
  const far = { name: "Étape lointaine fictive", latitude: 48.85, longitude: 2.35 };
  const places = async (stops: { name: string; latitude: number | null; longitude: number | null }[], key = keyring) => {
    const sport = await tripSport(db.pool, trip(), "2026-12-25", { keyring: key, stops });
    if (sport.state !== "ready") throw new Error("le sport devrait être prêt");
    return sport;
  };

  it("sur place près d'une étape ; sans trace, on ne sait pas", async () => {
    const sport = await places([far, near]);
    expect(sport.workouts.map((w) => w.place)).toEqual([{ state: "unknown" }, { state: "on_site", stop: "Étape proche fictive", km: 3 }]);
    expect(sport.totals.onSite).toBe(1);
  });

  it("hors des étapes quand aucune n'est à moins de 25 km", async () => {
    const sport = await places([far]);
    expect(sport.workouts[1]!.place).toEqual({ state: "elsewhere" });
    expect(sport.totals.onSite).toBe(0);
  });

  it("aucune étape située : on ne sait pas, pour toutes", async () => {
    const sport = await places([{ name: "Étape sans position fictive", latitude: null, longitude: null }]);
    expect(sport.workouts.map((w) => w.place?.state)).toEqual(["unknown", "unknown"]);
    expect((await places([])).workouts.map((w) => w.place?.state)).toEqual(["unknown", "unknown"]);
  });

  it("une trace illisible (autre clé) ne casse rien : on ne sait pas", async () => {
    const sport = await places([near], parseKeyring(`autre:${generateKey()}`));
    expect(sport.workouts[1]!.place).toEqual({ state: "unknown" });
  });

  it("aucune coordonnée de la trace ne sort, et rien n'est écrit", async () => {
    const before = (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n;
    const text = JSON.stringify(await places([near, far]));
    expect(text).not.toMatch(/35\.5\d|-5\.3/);
    expect((await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n).toBe(before);
  });

  it("sans clé ni étapes données : par les dates seulement, comme avant", async () => {
    const sport = await tripSport(db.pool, trip(), "2026-12-25");
    if (sport.state !== "ready") throw new Error("le sport devrait être prêt");
    expect(sport.workouts.every((w) => w.place === undefined)).toBe(true);
    expect(sport.totals.onSite).toBeNull();
  });
});

describe("sport de tous les voyages, en une lecture", () => {
  it("rend les mêmes séances que la fiche de chaque voyage, en nombres seulement", async () => {
    const all = (await allTripsSport(db.pool, "2026-12-25"))!;
    const one = await tripSport(db.pool, trip(), "2026-12-25");
    if (one.state !== "ready") throw new Error("le sport devrait être prêt");
    expect(all[tripId]!.map((w) => [w.id, w.day])).toEqual(one.workouts.map((w) => [w.id, w.day]));
    expect(Object.keys(all[tripId]![0]!).sort()).toEqual(["day", "distanceM", "durationSeconds", "elevationGainM", "id"]);
    expect(JSON.stringify(all)).not.toContain("Sortie fictive");
  });

  it("un voyage qui chevauche le premier reçoit la séance commune ; un voyage à venir ou sans dates, rien", async () => {
    const overlap = (
      await runAction(db.pool, owner, "travel.trip.create", { title: "Suite fictive", startsOn: "2025-09-18", endsOn: "2025-09-20" })
    ).id;
    const future = (
      await runAction(db.pool, owner, "travel.trip.create", { title: "Projet fictif", startsOn: "2027-05-01", endsOn: "2027-05-03" })
    ).id;
    const idea = (await runAction(db.pool, owner, "travel.trip.create", { title: "Idée fictive" })).id;
    const all = (await allTripsSport(db.pool, "2026-12-25"))!;
    // Le 18 au soir : commune aux deux voyages. Le 19 juste après minuit : seulement au second.
    expect(all[overlap]!.map((w) => w.day)).toEqual(["2025-09-18", "2025-09-19"]);
    expect(all[overlap]![0]!.id).toBe(all[tripId]!.at(-1)!.id);
    expect(all[future]).toBeUndefined();
    expect(all[idea]).toBeUndefined();
    // En cours de voyage, la lecture s'arrête à aujourd'hui.
    expect((await allTripsSport(db.pool, "2025-09-16"))![tripId]).toHaveLength(1);
  });

  it("les statistiques reçoivent le sport ; module éteint : null, et rien n'est lu", async () => {
    expect(Object.keys((await loadStatsExtras(db.pool, "2026-12-25")).sport!).length).toBe(2);
    await setModuleEnabled(db.pool, "sport", false, me);
    expect(await allTripsSport(db.pool, "2026-12-25")).toBeNull();
    expect((await loadStatsExtras(db.pool, "2026-12-25")).sport).toBeNull();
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
