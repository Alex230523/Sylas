import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { getPlace } from "@/domains/travel/places";
import { placePhotos } from "@/domains/travel/place-photos";
import { removeTrip } from "@/domains/travel/trips";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Photos prises dans un lieu, contre une vraie base : par la position (10 km), sinon par la ville qu'Immich donne ;
 * vidéos et voyages retirés laissés de côté ; rien n'est écrit. Lieux, voyages et photos fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const asset = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const place = async (input: Record<string, unknown>) =>
  (await getPlace(db.pool, (await runAction(db.pool, owner, "travel.place.create", input)).id))!;
let tripA = "";
let tripB = "";
let removed = "";

type Shot = { n: number; day: string; at?: [number, number]; city?: string; country?: string; favorite?: boolean; video?: boolean };
const shoot = (tripId: string, s: Shot) =>
  db.pool.query(
    `INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day, latitude, longitude, city, country_code, favorite, video)
     VALUES ($1, $2, $3::date + interval '12 hours', $3, $4, $5, $6, $7, $8, $9)`,
    [
      tripId,
      asset(s.n),
      s.day,
      s.at?.[0] ?? null,
      s.at?.[1] ?? null,
      s.city ?? null,
      s.country ?? null,
      s.favorite ?? false,
      s.video ?? false,
    ],
  );

beforeAll(async () => {
  db = await createTestDatabase("atlas_place_photos");
  const trip = async (title: string, startsOn: string, endsOn: string) =>
    (await runAction(db.pool, owner, "travel.trip.create", { title, startsOn, endsOn })).id;
  tripA = await trip("Escale fictive", "2023-05-01", "2023-05-05");
  tripB = await trip("Retour fictif", "2024-09-10", "2024-09-12");
  removed = await trip("Voyage retiré fictif", "2022-01-01", "2022-01-03");
  // Autour d'un point fictif (38,70 ; −9,14) : 1 km, 6 km, puis 30 km (dehors).
  await shoot(tripA, { n: 1, day: "2023-05-02", at: [38.709, -9.14], city: "Ville Fictive", country: "PT" });
  await shoot(tripA, { n: 2, day: "2023-05-03", at: [38.75, -9.16], city: "Ville Fictive", country: "PT", favorite: true });
  await shoot(tripA, { n: 3, day: "2023-05-04", at: [38.97, -9.14], city: "Bourg Fictif", country: "PT" });
  await shoot(tripA, { n: 4, day: "2023-05-04", at: [38.701, -9.141], city: "Ville Fictive", country: "PT", video: true });
  await shoot(tripB, { n: 5, day: "2024-09-11", at: [38.7, -9.139], city: "Ville Fictive", country: "PT" });
  await shoot(removed, { n: 6, day: "2022-01-02", at: [38.7, -9.14], city: "Ville Fictive", country: "PT", favorite: true });
  // Sans position : seulement la ville donnée par Immich.
  await shoot(tripB, { n: 7, day: "2024-09-12", city: "Hameau Fictif", country: "PT" });
  await runAction(db.pool, owner, "travel.trip.remove", { id: removed });
});
afterAll(async () => {
  await db?.drop();
});

describe("photos prises dans un lieu", () => {
  it("par la position : à 10 km au plus, sans les vidéos ni les voyages retirés", async () => {
    const photos = await placePhotos(db.pool, await place({ name: "Ville Fictive", countryCode: "PT", latitude: 38.7, longitude: -9.14 }));
    expect(photos).toMatchObject({ total: 3, favorites: 1, by: "position" });
    // La favorite l'emporte, même plus ancienne que la photo du second voyage.
    expect(photos.cover).toMatchObject({ assetId: asset(2), tripId: tripA, day: "2023-05-03", favorite: true });
    expect(photos.cover!.km).toBeGreaterThan(5);
    expect(photos.cover!.km).toBeLessThan(10);
    // Les voyages, du plus récent au plus ancien, avec leur nombre de photos prises ici.
    expect(photos.trips).toEqual([
      { id: tripB, title: "Retour fictif", photos: 1 },
      { id: tripA, title: "Escale fictive", photos: 2 },
    ]);
  });

  it("sans favorite, la plus récente", async () => {
    await db.pool.query(`UPDATE trip_photos SET favorite = false WHERE asset_id = $1`, [asset(2)]);
    const photos = await placePhotos(
      db.pool,
      await place({ name: "Ville Fictive (bis)", countryCode: "PT", latitude: 38.7, longitude: -9.14 }),
    );
    expect(photos.cover).toMatchObject({ assetId: asset(5), tripId: tripB });
    await db.pool.query(`UPDATE trip_photos SET favorite = true WHERE asset_id = $1`, [asset(2)]);
  });

  it("un lieu loin de toute photo : rien, et on sait comment on a cherché", async () => {
    expect(await placePhotos(db.pool, await place({ name: "Loin Fictif", countryCode: "PT", latitude: 41.1, longitude: -8.6 }))).toEqual({
      total: 0,
      favorites: 0,
      cover: null,
      chosen: false,
      gallery: [],
      trips: [],
      by: "position",
    });
  });

  it("un lieu sans position : par la ville qu'Immich donne, dans le même pays, à l'accent près", async () => {
    const photos = await placePhotos(db.pool, await place({ name: "hameau fictif", countryCode: "PT" }));
    expect(photos).toMatchObject({ total: 1, by: "city", cover: { assetId: asset(7), km: null } });
    // Le même nom dans un autre pays, ou sans pays : rien.
    expect((await placePhotos(db.pool, await place({ name: "Hameau Fictif", countryCode: "ES" }))).total).toBe(0);
    expect(await placePhotos(db.pool, await place({ name: "Hameau Fictif" }))).toMatchObject({ total: 0, by: "none" });
  });

  it("un pays ou une région n'ont pas de couverture", async () => {
    for (const kind of ["country", "region"] as const)
      expect(
        await placePhotos(
          db.pool,
          await place({ name: `Territoire fictif ${kind}`, kind, countryCode: "PT", latitude: 38.7, longitude: -9.14 }),
        ),
      ).toMatchObject({
        total: 0,
        cover: null,
        by: "none",
      });
  });

  it("ne lit que des photos de voyage et n'écrit rien", async () => {
    const before = (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n;
    await placePhotos(db.pool, { kind: "city", name: "Ville Fictive", city: null, countryCode: "PT", latitude: 38.7, longitude: -9.14 });
    expect((await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n).toBe(before);
  });

  it("de quoi choisir : les photos prises ici, favorites d'abord puis les plus récentes ; sans choix, la première", async () => {
    const photos = await placePhotos(
      db.pool,
      await place({ name: "Ville Fictive (ter)", countryCode: "PT", latitude: 38.7, longitude: -9.14 }),
    );
    expect(photos.gallery.map((p) => p.assetId)).toEqual([asset(2), asset(5), asset(1)]);
    expect(photos).toMatchObject({ chosen: false, cover: { assetId: asset(2) } });
  });
});

describe("couverture d'un lieu choisie par Alex", () => {
  let id = "";
  const read = async () => placePhotos(db.pool, (await getPlace(db.pool, id))!);
  const set = (assetId: string | null) => runAction(db.pool, owner, "travel.place.cover.set", { id, assetId });

  it("une photo prise ici devient la couverture, à la place du choix automatique", async () => {
    id = (await place({ name: "Ville Fictive (choix)", countryCode: "PT", latitude: 38.7, longitude: -9.14 })).id;
    await set(asset(1));
    expect(await read()).toMatchObject({ chosen: true, cover: { assetId: asset(1), favorite: false }, total: 3 });
  });

  it("refusées : une photo prise ailleurs, une vidéo, une photo d'un voyage retiré, une photo inconnue, un identifiant mal formé", async () => {
    for (const assetId of [asset(3), asset(4), asset(6), asset(999)])
      await expect(set(assetId), assetId).rejects.toThrow(/pas été prise dans ce lieu/);
    await expect(set("pas-un-identifiant")).rejects.toThrow();
    await expect(runAction(db.pool, owner, "travel.place.cover.set", { id: asset(42), assetId: asset(1) })).rejects.toThrow(/introuvable/);
    expect((await read()).cover).toMatchObject({ assetId: asset(1) });
  });

  it("un pays n'a pas de photo à choisir", async () => {
    const country = (await place({ name: "Pays fictif (choix)", kind: "country", countryCode: "PT", latitude: 38.7, longitude: -9.14 })).id;
    await expect(runAction(db.pool, owner, "travel.place.cover.set", { id: country, assetId: asset(1) })).rejects.toThrow(
      /pas été prise dans ce lieu/,
    );
  });

  it("l'événement dit que la couverture a changé, pas laquelle", async () => {
    const events = (
      await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE item_id = $1 AND type = 'item.updated' ORDER BY id`, [id])
    ).rows.map((r) => r.payload);
    expect(events.at(-1)).toEqual({ fields: ["cover"] });
    expect(JSON.stringify(events)).not.toContain(asset(1));
  });

  it("revenir au choix automatique", async () => {
    await set(null);
    expect(await read()).toMatchObject({ chosen: false, cover: { assetId: asset(2) } });
  });

  it("un choix qui n'est plus une photo prise ici est ignoré : le lieu déplacé, puis le voyage retiré", async () => {
    await set(asset(5));
    expect((await read()).chosen).toBe(true);
    // Le lieu part à 30 km : la photo choisie n'est plus « ici », celle du bourg l'est.
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { latitude: 38.97, longitude: -9.14 } });
    expect(await read()).toMatchObject({ chosen: false, cover: { assetId: asset(3) }, total: 1 });
    // Revenu à sa place : le choix gardé reprend.
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { latitude: 38.7, longitude: -9.14 } });
    expect(await read()).toMatchObject({ chosen: true, cover: { assetId: asset(5) } });
    // Le voyage de la photo est retiré : le choix automatique reprend, sans erreur.
    await removeTrip(db.pool, tripB, "owner");
    expect(await read()).toMatchObject({ chosen: false, cover: { assetId: asset(2) }, total: 2 });
  });
});
