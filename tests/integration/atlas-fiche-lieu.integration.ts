import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { createItem } from "@/lib/items/items";
import { linkItems } from "@/lib/items/links";
import { listPlaces, getPlace } from "@/domains/travel/places";
import { mergePreview } from "@/domains/travel/place-merge";
import { buildExport, loadExportData } from "@/domains/travel/export";
import { mapData } from "@/domains/travel/map";
import { filterPins, parseMapFilter } from "@/domains/travel/map-filter";
import { placeCard } from "@/domains/travel/place-card";
import { getWish } from "@/domains/travel/wishes";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Fiche d'une destination, lot 15, contre une vraie base : favori et note, visite notée à la main, fusion de
 * deux fiches avec son aperçu, et réimport qui ne recrée pas la fiche absorbée. Lieux fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const TODAY = new Date().toISOString().slice(0, 10);
// Deux jours plus tard : « demain » quel que soit le fuseau de la machine.
const TOMORROW = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
const place = async (input: Record<string, unknown>) => (await runAction(db.pool, owner, "travel.place.create", input)).id;
const events = async (type: string) =>
  (await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = $1 ORDER BY id`, [type])).rows.map((r) => r.payload);

beforeAll(async () => {
  db = await createTestDatabase("atlas_fiche_lieu");
});
afterAll(async () => {
  await db?.drop();
});

describe("favori, note et visite à la main", () => {
  let id = "";

  it("un lieu naît sans favori ni note ; Alex les pose et les retire", async () => {
    id = await place({ name: "Anse Fictive", countryCode: "PT" });
    expect(await getPlace(db.pool, id)).toMatchObject({ favorite: false, rating: null });
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { favorite: true, rating: 4 } });
    expect(await getPlace(db.pool, id)).toMatchObject({ favorite: true, rating: 4 });
    // Changer autre chose ne les touche pas.
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { city: "Ville Fictive" } });
    expect(await getPlace(db.pool, id)).toMatchObject({ favorite: true, rating: 4, city: "Ville Fictive" });
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { rating: null, favorite: false } });
    expect(await getPlace(db.pool, id)).toMatchObject({ favorite: false, rating: null });
    await expect(runAction(db.pool, owner, "travel.place.update", { id, patch: { rating: 6 } })).rejects.toThrow();
    await expect(runAction(db.pool, owner, "travel.place.update", { id, patch: { rating: 0 } })).rejects.toThrow();
  });

  it("une visite notée à la main pose les jours, puis les élargit seulement", async () => {
    const first = await runAction(db.pool, owner, "travel.place.visit", { id, visit: { from: "2019-08-03" } });
    expect(first).toEqual({ discovered: true });
    expect(await getPlace(db.pool, id)).toMatchObject({ firstVisitedOn: "2019-08-03", lastVisitedOn: "2019-08-03" });
    await runAction(db.pool, owner, "travel.place.visit", { id, visit: { from: "2022-05-10", to: "2022-05-14" } });
    await runAction(db.pool, owner, "travel.place.visit", { id, visit: { from: "2020-01-01" } });
    expect(await getPlace(db.pool, id)).toMatchObject({ firstVisitedOn: "2019-08-03", lastVisitedOn: "2022-05-14" });
  });

  it("refuse un jour à venir, une période à l'envers, un lieu inconnu", async () => {
    await expect(runAction(db.pool, owner, "travel.place.visit", { id, visit: { from: TOMORROW } })).rejects.toThrow(/jour passé/);
    await expect(
      runAction(db.pool, owner, "travel.place.visit", { id, visit: { from: "2020-02-02", to: "2020-02-01" } }),
    ).rejects.toThrow();
    await expect(
      runAction(db.pool, owner, "travel.place.visit", { id: "00000000-0000-4000-8000-000000000000", visit: { from: "2020-02-02" } }),
    ).rejects.toThrow(/introuvable/);
  });
});

describe("fusionner deux fiches du même lieu", () => {
  let keep = "";
  let other = "";
  let trip = "";

  beforeAll(async () => {
    // La fiche gardée : saisie à la main, sans position ni pays, avec une note.
    keep = await place({ name: "Port-Azur" });
    await runAction(db.pool, owner, "travel.place.update", { id: keep, patch: { rating: 3, city: "Azur" } });
    // La fiche absorbée : positionnée, visitée, avec une étape, un billet, une mention et un souhait détaillé.
    other = await place({ name: "Port Azur", countryCode: "BE", city: "Azur-sur-Mer", latitude: 51.09, longitude: 2.59 });
    await runAction(db.pool, owner, "travel.place.update", { id: other, patch: { rating: 5, favorite: true } });
    await runAction(db.pool, owner, "travel.wish.save", { id: other, wish: { priority: 1, days: 3 } });
    trip = (
      await runAction(db.pool, owner, "travel.trip.create", { title: "Escale fictive", startsOn: "2024-06-01", endsOn: "2024-06-04" })
    ).id;
    await runAction(db.pool, owner, "travel.stop.add", {
      tripId: trip,
      stop: { placeId: other, arriveOn: "2024-06-01", leaveOn: "2024-06-04" },
    });
    const ticket = await createItem(db.pool, { kind: "ticket", title: "Billet fictif" }, "owner");
    await db.pool.query(
      `INSERT INTO tickets (item_id, category, place_id, starts_on, source) VALUES ($1, 'museum', $2, '2024-06-02', 'manual')`,
      [ticket.id, other],
    );
    await linkItems(db.pool, { fromItemId: trip, toItemId: other, relation: "mentions" }, "owner");
  });

  it("l'aperçu dit ce qui bougera, et n'écrit rien", async () => {
    const before = await db.pool.query(`SELECT count(*)::int AS n FROM events`);
    const preview = await mergePreview(db.pool, keep, other);
    expect(preview).toMatchObject({
      keep: { id: keep, name: "Port-Azur" },
      other: { id: other, name: "Port Azur" },
      stops: 1,
      tickets: 1,
      mentions: 1,
      firstVisitedOn: "2024-06-01",
      lastVisitedOn: "2024-06-04",
      wish: "moved",
      otherCountry: false,
    });
    expect(preview!.filled.sort()).toEqual(["détail du souhait", "pays", "position"]);
    // Ville et note diffèrent : la fiche gardée garde les siennes. Le nom ne diffère qu'au tiret près.
    expect(preview!.kept.sort()).toEqual(["note", "ville"]);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM events`)).rows).toEqual(before.rows);
    expect(await getPlace(db.pool, other)).not.toBeNull();
  });

  it("pas d'aperçu pour une fiche inconnue ou pour elle-même", async () => {
    expect(await mergePreview(db.pool, keep, keep)).toBeNull();
    expect(await mergePreview(db.pool, keep, "00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await mergePreview(db.pool, keep, "pas-un-identifiant")).toBeNull();
    await expect(runAction(db.pool, owner, "travel.place.merge", { id: keep, merge: { otherId: keep } })).rejects.toThrow();
  });

  it("la fusion fait ce que l'aperçu a dit", async () => {
    const preview = await mergePreview(db.pool, keep, other);
    const done = await runAction(db.pool, owner, "travel.place.merge", { id: keep, merge: { otherId: other } });
    expect(done).toEqual(preview);

    expect(await getPlace(db.pool, other)).toBeNull();
    expect(await getPlace(db.pool, keep)).toMatchObject({
      name: "Port-Azur",
      city: "Azur",
      countryCode: "BE",
      latitude: 51.09,
      longitude: 2.59,
      rating: 3,
      favorite: true,
      firstVisitedOn: "2024-06-01",
      lastVisitedOn: "2024-06-04",
    });
    const card = await placeCard(db.pool, keep, TODAY);
    expect(card!.visits.map((v) => v.tripId)).toEqual([trip]);
    expect(card!.nights).toBe(3);
    expect(card!.mentionedIn.map((t) => t.id)).toEqual([trip]);
    expect((await db.pool.query(`SELECT place_id::text FROM tickets`)).rows).toEqual([{ place_id: keep }]);
    // Le souhait suit : il est réalisé, puisque la fiche est visitée.
    expect(await getWish(db.pool, keep, TODAY)).toMatchObject({ stage: "done", priority: 1, days: 3 });
    expect((await db.pool.query(`SELECT 1 FROM travel_wishes WHERE place_id = $1`, [other])).rowCount).toBe(0);
  });

  it("l'événement porte des nombres, le journal d'audit la fiche absorbée, jamais un nom", async () => {
    expect(await events("travel.place_merged")).toEqual([{ stops: 1, tickets: 1, mentions: 1 }]);
    const audit = await db.pool.query<{ target: string; details: unknown }>(
      `SELECT target, details FROM audit_log WHERE action = 'travel.place_merged'`,
    );
    expect(audit.rows).toEqual([{ target: keep, details: { absorbed: other } }]);
  });

  it("une fiche déjà absorbée ne se fusionne plus", async () => {
    await expect(runAction(db.pool, owner, "travel.place.merge", { id: keep, merge: { otherId: other } })).rejects.toThrow(/introuvable/);
  });

  it("sans visite datée, « j'y suis allé » l'emporte sur « souhait » ; un détail de souhait déjà là est gardé", async () => {
    const a = await place({ name: "Rade Fictive" });
    const b = await place({ name: "Rade Fictive" });
    await runAction(db.pool, owner, "travel.wish.save", { id: a, wish: { priority: 2 } });
    await runAction(db.pool, owner, "travel.wish.save", { id: b, wish: { priority: 1 } });
    await runAction(db.pool, owner, "travel.place.update", { id: b, patch: { presence: "confirmed" } });
    const done = await runAction(db.pool, owner, "travel.place.merge", { id: a, merge: { otherId: b } });
    expect(done).toMatchObject({ wish: "kept", presence: "confirmed", firstVisitedOn: null, filled: [], kept: [] });
    expect(await getPlace(db.pool, a)).toMatchObject({ presence: "confirmed" });
    expect(await getWish(db.pool, a, TODAY)).toMatchObject({ priority: 2, stage: "done" });
  });

  it("deux pays différents : l'aperçu le signale", async () => {
    const a = await place({ name: "Valdor", countryCode: "BE" });
    const b = await place({ name: "Valdor", countryCode: "FR" });
    expect(await mergePreview(db.pool, a, b)).toMatchObject({ otherCountry: true, kept: ["pays"] });
  });
});

describe("favori, note et souhait sur la carte et dans l'export", () => {
  let star = "";
  let wish = "";

  beforeAll(async () => {
    star = await place({ name: "Belvédère Fictif", countryCode: "IT", latitude: 45.1, longitude: 7.6, visitedOn: "2021-07-01" });
    await runAction(db.pool, owner, "travel.place.update", { id: star, patch: { favorite: true, rating: 5 } });
    wish = (
      await runAction(db.pool, owner, "travel.wish.create", {
        name: "Lagune Fictive",
        countryCode: "IT",
        priority: 2,
        season: "spring",
        year: 2028,
        days: 6,
        budget: 950.5,
        saved: 100,
        activities: "Canoë au lever du jour",
      })
    ).id;
  });

  it("la carte sait quels lieux sont favoris, et le filtre ne garde qu'eux", async () => {
    const { pins } = await mapData(db.pool, TODAY);
    expect(pins.find((p) => p.id === star)).toMatchObject({ favorite: true, status: "visited" });
    // « Port-Azur », gardé par la fusion plus haut, est favori lui aussi.
    const kept = filterPins(pins, parseMapFilter({ favoris: "1" }));
    expect(kept.map((p) => p.id)).toContain(star);
    expect(kept.every((p) => p.favorite)).toBe(true);
    const plain = await place({ name: "Halte Fictive", countryCode: "IT", latitude: 45.2, longitude: 7.7, visitedOn: "2021-07-02" });
    const again = (await mapData(db.pool, TODAY)).pins;
    expect(again.find((p) => p.id === plain)).toMatchObject({ favorite: false });
    expect(filterPins(again, parseMapFilter({ favoris: "1" })).map((p) => p.id)).not.toContain(plain);
  });

  it("l'export complet porte favori, note et détail du souhait ; la version à partager, rien de cela", async () => {
    const data = await loadExportData(db.pool, TODAY);
    expect(data.places.find((p) => p.id === star)).toMatchObject({ favorite: true, rating: 5, wish: null });
    expect(data.places.find((p) => p.id === wish)).toMatchObject({
      favorite: false,
      rating: null,
      status: "wishlist",
      wish: { priority: 2, season: "spring", year: 2028, days: 6, budgetCents: 95_050, savedCents: 10_000 },
    });
    const full = buildExport(data, "csv", { today: TODAY }).body;
    expect(full).toMatch(/Lagune Fictive.*,Moyenne,Printemps 2028,6,950\.5,100/);
    expect(full).toMatch(/Belvédère Fictif.*,oui,5,/);
    // Les envies écrites ne sortent dans aucun export.
    for (const format of ["csv", "json", "geojson", "kml"] as const)
      expect(buildExport(data, format, { today: TODAY }).body).not.toContain("Canoë");
    for (const format of ["csv", "json"] as const) {
      const shared = buildExport(data, format, { today: TODAY, shared: true }).body;
      expect(shared).toContain("Belvédère Fictif");
      // Le budget se cherche avec sa virgule : l'export à partager garde les identifiants des lieux, et « 950 » tout
      // seul peut se trouver par hasard dans l'un d'eux.
      expect(shared).not.toMatch(/Favori|favorite|rating|Souhait|wish|budgetCents|950\.5|95050|Lagune/);
    }
  });
});

describe("fusion et import Pin Traveler", () => {
  const HEADER =
    "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
  const line = (name: string, lat: number, lng: number) =>
    `"${name}","IT","Italy","","","","","${lat}","${lng}","false","1000.5","0","0","0",""`;
  const files = [
    { name: "userPins.csv", text: [HEADER, "", line("Cala Fictive", 40.5, 14.2), line("Crique Fictive", 40.503, 14.2), ""].join("\n") },
  ];
  const calas = async () =>
    (await listPlaces(db.pool))
      .filter((p) => p.name === "Cala Fictive" || p.name === "Crique Fictive")
      .sort((x, y) => x.name.localeCompare(y.name));

  it("deux épingles voisines, fusionnées : un réimport du même export ne recrée pas la fiche absorbée", async () => {
    await runAction(db.pool, owner, "travel.import.apply", { files });
    const [a, b] = await calas();
    expect(b).toBeDefined();
    const card = await placeCard(db.pool, a!.id, TODAY);
    expect(card!.nearby.map((n) => n.id)).toEqual([b!.id]);
    await runAction(db.pool, owner, "travel.place.merge", { id: a!.id, merge: { otherId: b!.id } });
    expect((await calas()).map((p) => p.id)).toEqual([a!.id]);
    await runAction(db.pool, owner, "travel.import.apply", { files });
    expect((await calas()).map((p) => p.id)).toEqual([a!.id]);
  });
});
