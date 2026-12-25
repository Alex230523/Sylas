import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { listAudit } from "@/lib/audit/audit";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { exportAtlas } from "@/domains/travel/export";
import { mapData } from "@/domains/travel/map";
import { listImportBatches, previewPinTravelerImport, undoImportBatch } from "@/domains/travel/pin-traveler-import";
import { placeCard } from "@/domains/travel/place-card";
import { listPlaces } from "@/domains/travel/places";
import { buildTimeline, computeAtlasStats } from "@/domains/travel/stats";
import { getTrip, listTrips } from "@/domains/travel/trips";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Import Pin Traveler (atlas, 24/12/2026) contre une vraie base : de l'aperçu
 * à la carte, réimport sans doublon, confirmation des lieux sans date,
 * annulation qui protège ce qu'Alex a touché. Lieux fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const TODAY = "2026-12-24";

const PIN_HEADER =
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
const TRIP_HEADER =
  "Name,Trip Name,Start Date,End Date,Nights,ISO Code,Local Country,State Short Name,State Long Name,Latitude,Longitude,Distance From Home (in meters),Description";

type Pin = [name: string, iso: string, country: string, lat: number, lng: number, visits?: number, wish?: boolean];
const pinLine = ([name, iso, country, lat, lng, visits = 0, wish = false]: Pin) =>
  `"${name}","${iso}","${country}","","","","","${lat}","${lng}","${wish}","1000.5","${visits}","0","0",""`;
const pinsCsv = (pins: Pin[]) => [PIN_HEADER, "", ...pins.map(pinLine), ""].join("\n");

const BASE: Pin[] = [
  ["Morocco", "MA", "Morocco", 31.79, -7.09],
  ["Tanja Fictive", "MA", "Morocco", 35.7594651, -5.8339543, 1],
  ["Chaouen Fictive", "MA", "Morocco", 35.168796, -5.2683641, 1],
  ["Titwan Fictive", "MA", "Morocco", 35.5888995, -5.3625516, 1],
  ["Cabo Azul", "MA", "Morocco", 35.66, -5.29],
  ["M'tiq", "MA", "Morocco", 35.68, -5.32],
  ["Valdor", "BE", "Belgium", 50.0884, 4.297],
  ["Valdor", "BE", "Belgium", 50.047, 4.3221],
  ["Port-Azur", "BE", "Belgium", 51.0962794, 2.5905629],
  ["Port-Azur", "BE", "Belgium", 51.096303, 2.5905441],
  ["Chebra", "TN", "Tunisia", 34.2086951, 7.9157099],
  ["Tamra", "TN", "Tunisia", 34.2086951, 7.9157099],
  ["Montclair", "FR", "France", 46.2, 2.2],
  ["Sainte-Fiction", "FR", "France", 47.1, 1.1],
];
const TRIPS = [
  TRIP_HEADER,
  "",
  '"Tanja → Titwan","","2025-09-15 00:00:00 +0000","26 Sep 2025","","","","","","","","",""',
  '"Tanja Fictive","","15 Sep 2025","18 Sep 2025","3","MA","Morocco","","","35.7594651","-5.8339543","1000.5",""',
  '"Chaouen Fictive","","18 Sep 2025","22 Sep 2025","4","MA","Morocco","","","35.168796","-5.2683641","1000.5",""',
  '"Titwan Fictive","","22 Sep 2025","26 Sep 2025","4","MA","Morocco","","","35.5888995","-5.3625516","1000.5","On réside à Cabo Azúl et on va une journée à M’Tiq"',
  "",
].join("\n");
const files = (pins: Pin[] = BASE) => [
  { name: "userPins.csv", text: pinsCsv(pins) },
  { name: "userPlaces.csv", text: `${PIN_HEADER}\n\n` },
  { name: "userTrips 2.csv", text: TRIPS },
];
const apply = (input: { files: { name: string; text: string }[]; options?: Record<string, unknown> }) =>
  runAction(db.pool, owner, "travel.import.apply", input);
const count = async (sql: string, values: unknown[] = []) => (await db.pool.query<{ n: number }>(sql, values)).rows[0]!.n;
const livePlaces = () => count(`SELECT count(*)::int AS n FROM places p JOIN items i ON i.id = p.item_id WHERE i.archived_at IS NULL`);

beforeAll(async () => {
  db = await createTestDatabase("atlas");
});

afterAll(async () => {
  await db?.drop();
});

describe("import Pin Traveler", () => {
  it("montre le lot avant d'écrire : homonymes gardés, doublon probable en attente, voyage de 11 nuits", async () => {
    const preview = await previewPinTravelerImport(db.pool, { files: files() });
    expect(preview.files.map((f) => [f.kind, f.dataRows])).toEqual([
      ["pins", 14],
      ["places", 0],
      ["trips", 4],
    ]);
    expect(preview.counts).toMatchObject({
      created: 13,
      deferred: 1,
      known: 0,
      tripsCreated: 1,
      stops: 3,
      dated: 3,
      toConfirm: 10,
      countriesInFiles: 4,
    });
    expect(preview.groups.homonyms).toHaveLength(1);
    expect(preview.groups.probable).toHaveLength(1);
    expect(preview.groups.superposed).toHaveLength(1);
    const trip = preview.trips[0]!;
    expect(trip).toMatchObject({ title: "Tanja → Titwan", startsOn: "2025-09-15", endsOn: "2025-09-26", nights: 11, outcome: "new" });
    expect(trip.stops.map((s) => [s.target, s.nights])).toEqual([
      ["pin", 3],
      ["pin", 4],
      ["pin", 4],
    ]);
    // La note nomme deux épingles : des liens à confirmer, pas des étapes.
    expect(trip.stops[2]!.mentions.map((m) => [m.name, m.linked])).toEqual([
      ["Cabo Azul", false],
      ["M'tiq", false],
    ]);
    expect(preview.anomalies.some((a) => a.code === "file_empty" && a.file === "userPlaces.csv")).toBe(true);
    expect(await livePlaces()).toBe(0);
  });

  it("écrit un lot : trois étapes datées reliées aux épingles, le reste « à confirmer », rien réduit à trois destinations", async () => {
    const report = await apply({ files: files() });
    expect(report.batchId).toBeTruthy();
    expect(await livePlaces()).toBe(13);
    const trips = await listTrips(db.pool, TODAY);
    expect(trips).toHaveLength(1);
    const trip = (await getTrip(db.pool, trips[0]!.id, TODAY))!;
    expect(trip.itinerary.map((s) => [s.name, s.arriveOn, s.leaveOn])).toEqual([
      ["Tanja Fictive", "2025-09-15", "2025-09-18"],
      ["Chaouen Fictive", "2025-09-18", "2025-09-22"],
      ["Titwan Fictive", "2025-09-22", "2025-09-26"],
    ]);
    expect(trip.itinerary[2]!.notes).toBe("On réside à Cabo Azúl et on va une journée à M’Tiq");

    const map = await mapData(db.pool, TODAY);
    expect(map.pins).toHaveLength(13);
    expect(
      map.pins
        .filter((p) => p.status === "visited")
        .map((p) => p.name)
        .sort(),
    ).toEqual(["Chaouen Fictive", "Tanja Fictive", "Titwan Fictive"]);
    expect(map.pins.filter((p) => p.status === "to_confirm")).toHaveLength(10);
    // Les pays visités viennent des confirmations, pas des codes présents dans le fichier.
    expect(map.atlasCountries.map((c) => c.code)).toEqual(["MA"]);
    // La visite comptée par la source et l'étape ne se cumulent pas : un seul séjour, ses vraies dates.
    const tanja = (await listPlaces(db.pool)).find((p) => p.name === "Tanja Fictive")!;
    expect([tanja.firstVisitedOn, tanja.lastVisitedOn, tanja.presence, tanja.source]).toEqual([
      "2025-09-15",
      "2025-09-18",
      null,
      "pin_traveler",
    ]);
    // Deux homonymes, deux repères superposés : quatre lieux.
    expect((await listPlaces(db.pool)).filter((p) => ["Valdor", "Chebra", "Tamra"].includes(p.name))).toHaveLength(4);

    // Statistiques et chronologie lues en base : un voyage daté, dix lieux hors de tout total.
    const facts = await loadAtlasFacts(db.pool);
    const stats = computeAtlasStats(facts, { today: TODAY });
    const figure = (id: string) => stats.sections.flatMap((section) => section.figures).find((f) => f.id === id)!;
    expect(figure("countries").items.map((i) => i.id)).toEqual(["MA"]);
    expect([figure("places").value, figure("to_confirm").value, figure("nights").value, figure("trips").value]).toEqual([3, 10, 11, 1]);
    expect(figure("km").value).toBeGreaterThan(80);
    // La distance au domicile vient de la source (ici 1 000,5 m), jamais d'une somme.
    expect(figure("farthest")).toMatchObject({ value: 1, nature: "estimate" });
    expect(stats.years).toEqual([{ year: 2025, trips: 1, nights: 11, km: figure("km").value, newCountries: ["MA"], places: 3 }]);
    const timeline = buildTimeline(facts, TODAY);
    expect(timeline.events.map((e) => [e.kind, e.from, e.to, e.nights, e.stops.length])).toEqual([
      ["trip", "2025-09-15", "2025-09-26", 11, 3],
    ]);
    expect(timeline.undated).toEqual([]);

    // La fiche d'une destination : sa visite datée, son voyage, sa provenance d'origine, ses voisins.
    const card = (await placeCard(db.pool, tanja.id, TODAY))!;
    expect(card.visits).toEqual([
      { tripId: trip.id, tripTitle: "Tanja → Titwan", arriveOn: "2025-09-15", leaveOn: "2025-09-18", nights: 3 },
    ]);
    expect(card.nights).toBe(3);
    expect(card.provenance).toMatchObject({
      file: "userPins.csv",
      name: "Tanja Fictive",
      visits: 1,
      distanceFromHomeM: 1000.5,
      localCountry: "Morocco",
    });
    expect(card.nearby).toEqual([]);
    const titwan = (await listPlaces(db.pool)).find((p) => p.name === "Titwan Fictive")!;
    expect((await placeCard(db.pool, titwan.id, TODAY))!.nearby.map((p) => p.name)).toEqual(["Cabo Azul", "M'tiq"]);
    const chebra = (await listPlaces(db.pool)).find((p) => p.name === "Chebra")!;
    expect((await placeCard(db.pool, chebra.id, TODAY))!.superposed.map((p) => p.name)).toEqual(["Tamra"]);
    expect(await placeCard(db.pool, "00000000-0000-4000-8000-000000000000", TODAY)).toBeNull();

    // Exports ouverts lus en base ; le GPX est refusé (pas de trace réelle) ; l'audit ne nomme aucun lieu.
    const csv = await exportAtlas(db.pool, { format: "csv" }, "owner", TODAY);
    expect([csv.places, csv.trips]).toEqual([13, 1]);
    expect(csv.body).toContain(
      "Tanja Fictive,Ville,Tanja Fictive,,Maroc,MA,35.7594651,-5.8339543,visité,2025-09-15,2025-09-18,pin_traveler",
    );
    const shared = JSON.parse((await exportAtlas(db.pool, { format: "geojson", shared: true }, "owner", TODAY)).body) as {
      features: { geometry: { type: string } }[];
    };
    expect(shared.features.map((f) => f.geometry.type).sort()).toEqual(["LineString", "Point", "Point", "Point"]);
    await expect(exportAtlas(db.pool, { format: "gpx" }, "owner", TODAY)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    // La carte en image : lue en base, avec les couleurs réglées ; une année ou un cadrage inconnus sont refusés.
    await runAction(db.pool, { kind: "owner" }, "travel.map.colors", {
      colors: { visited: "vert", confirmed: "azur", planned: "violet", to_confirm: "gris", wishlist: "ambre" },
    });
    const image = await exportAtlas(db.pool, { format: "svg", frame: "lieux" }, "owner", TODAY);
    expect(image.contentType).toBe("image/svg+xml; charset=utf-8");
    expect([image.places, image.trips]).toEqual([13, 1]);
    expect(image.body).toContain('fill="#047857" fill-opacity="0.45"><title>Maroc</title>');
    expect(image.body).not.toMatch(/Tanja|Titwan|Cabo Azul/);
    const year = await exportAtlas(db.pool, { format: "svg", year: "2025", shared: true }, "owner", TODAY);
    expect(year.fileName).toBe(`sylas-voyages-${TODAY}-partage-2025-carte.svg`);
    expect(year.body).toContain("<title>Mes voyages en 2025</title>");
    await expect(exportAtlas(db.pool, { format: "svg", year: "vingt" }, "owner", TODAY)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(exportAtlas(db.pool, { format: "svg", frame: "lune" }, "owner", TODAY)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await runAction(db.pool, { kind: "owner" }, "travel.map.colors", { reset: true });
    const exported = (await listAudit(db.pool, { limit: 20 })).filter((a) => a.action === "travel.exported");
    expect(exported).toHaveLength(4);
    expect(exported.filter((a) => (a.details as { format?: string }).format === "svg")).toHaveLength(2);
    expect(JSON.stringify(exported)).not.toMatch(/Tanja|35\.75/);

    const events = await listEvents(db.pool, { limit: 500 });
    const applied = events.find((e) => e.type === "travel.import_applied")!;
    expect(applied.payload).toEqual({ places: 13, matched: 0, updated: 0, trips: 1 });
    expect(JSON.stringify(events.filter((e) => e.type.startsWith("travel.import")))).not.toMatch(/Tanja|35\.75/);
  });

  it("ne refait rien pour un fichier identique, ni pour un export vide", async () => {
    const before = await livePlaces();
    const again = await apply({ files: files() });
    expect(again.batchId).toBeNull();
    expect(again.counts).toMatchObject({ created: 0, known: 13, tripsCreated: 0, tripsKnown: 1 });
    const preview = await previewPinTravelerImport(db.pool, { files: files() });
    expect(preview.files[0]).toMatchObject({ alreadyImported: true, sameContent: true });
    await apply({ files: [{ name: "userPlaces.csv", text: `${PIN_HEADER}\n` }] });
    expect(await livePlaces()).toBe(before);
    expect(await listImportBatches(db.pool)).toHaveLength(1);
  });

  it("confirme les lieux sans date d'un coup, avec exceptions, sans inventer de séjour — et sait le défaire", async () => {
    const montclair = "pt|FR|montclair|46.20000|2.20000";
    const report = await apply({ files: files(), options: { confirmUndated: true, exceptions: [montclair] } });
    expect(report.counts).toMatchObject({ created: 0, updated: 9, toConfirm: 1 });
    const map = await mapData(db.pool, TODAY);
    expect(map.pins.filter((p) => p.status === "confirmed")).toHaveLength(9);
    expect(map.pins.find((p) => p.name === "Montclair")!.status).toBe("to_confirm");
    expect(map.atlasCountries.map((c) => c.code)).toEqual(["BE", "FR", "MA", "TN"]);
    expect(map.atlasCountries.find((c) => c.code === "BE")).toMatchObject({ firstVisitedOn: null });
    expect(await count(`SELECT count(*)::int AS n FROM places WHERE presence = 'confirmed' AND first_visited_on IS NOT NULL`)).toBe(0);
    expect(await count(`SELECT count(*)::int AS n FROM trips`)).toBe(1);

    const dry = await undoImportBatch(db.pool, report.batchId!, "owner", { dryRun: true });
    expect(dry).toEqual({ placesRemoved: 0, tripsRemoved: 0, placesRestored: 9, placesKept: 0, tripsKept: 0, linksRemoved: 0 });
    expect(await runAction(db.pool, owner, "travel.import.undo", { id: report.batchId! })).toEqual(dry);
    expect((await mapData(db.pool, TODAY)).pins.filter((p) => p.status === "to_confirm")).toHaveLength(10);
    expect(await livePlaces()).toBe(13);
    await expect(runAction(db.pool, owner, "travel.import.undo", { id: report.batchId! })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("réimport réordonné : dix ajouts, une correction locale gardée, une suppression à la source sans effet", async () => {
    const places = await listPlaces(db.pool);
    const corrected = places.find((p) => p.name === "Montclair")!;
    await runAction(db.pool, owner, "travel.place.update", { id: corrected.id, patch: { name: "Montclair-le-Haut" } });
    const added: Pin[] = Array.from({ length: 10 }, (_, i) => [`Ajout ${i + 1}`, "PT", "Portugal", 38 + i / 10, -9 + i / 10] as Pin);
    const reordered = [...BASE.filter((p) => p[0] !== "Sainte-Fiction"), ...added].reverse();

    const report = await apply({ files: files(reordered) });
    expect(report.counts).toMatchObject({ created: 10, updated: 0, matched: 0, tripsCreated: 0 });
    expect(await livePlaces()).toBe(23);
    const after = await listPlaces(db.pool);
    expect(after.find((p) => p.id === corrected.id)!.name).toBe("Montclair-le-Haut");
    // Disparue de l'export, toujours sur la carte.
    expect(after.some((p) => p.name === "Sainte-Fiction")).toBe(true);
    expect(await count(`SELECT count(*)::int AS n FROM items WHERE kind = 'place' AND archived_at IS NOT NULL`)).toBe(0);

    // Annulation : un ajout renommé et un autre relié à un voyage sont gardés, les huit autres partent.
    const [first, second] = after.filter((p) => p.name.startsWith("Ajout")).sort((a, b) => a.name.localeCompare(b.name));
    await runAction(db.pool, owner, "travel.place.update", { id: first!.id, patch: { name: "Ajout corrigé" } });
    const { id: tripId } = await runAction(db.pool, owner, "travel.trip.create", { title: "Week-end fictif" });
    await runAction(db.pool, owner, "travel.stop.add", { tripId, stop: { placeId: second!.id } });
    const dry = await undoImportBatch(db.pool, report.batchId!, "owner", { dryRun: true });
    expect(dry).toEqual({ placesRemoved: 8, tripsRemoved: 0, placesRestored: 0, placesKept: 2, tripsKept: 0, linksRemoved: 0 });
    expect(await livePlaces()).toBe(23);
    expect(await runAction(db.pool, owner, "travel.import.undo", { id: report.batchId! })).toEqual(dry);
    expect(await livePlaces()).toBe(15);
    expect((await listPlaces(db.pool)).map((p) => p.name)).toEqual(
      expect.arrayContaining(["Ajout corrigé", second!.name, "Montclair-le-Haut"]),
    );

    // Après l'annulation, le même fichier recrée les huit lieux partis, sans doubler les deux gardés.
    const replay = await apply({ files: files(reordered) });
    expect(replay.counts).toMatchObject({ created: 8, known: 14, deferred: 1 });
    expect(await livePlaces()).toBe(23);
  });

  it("tranche un doublon probable, suit un renommage à la source, et ne ramène pas un lieu retiré", async () => {
    const later = "pt|BE|port azur|51.09630|2.59054";
    const kept = await apply({ files: [files()[0]!], options: { duplicates: { [later]: "merge" } } });
    expect(kept.counts).toMatchObject({ created: 0, matched: 1, deferred: 0 });
    expect((await listPlaces(db.pool)).filter((p) => p.name === "Port-Azur")).toHaveLength(1);
    expect((await previewPinTravelerImport(db.pool, { files: [files()[0]!] })).counts).toMatchObject({ deferred: 0, known: 14 });

    // « Tamra » devient « Tamra-la-Neuve » dans Pin Traveler, au même endroit : même lieu, nom suivi.
    const renamed = BASE.map((p) => (p[0] === "Tamra" ? (["Tamra-la-Neuve", ...p.slice(1)] as Pin) : p));
    const before = await livePlaces();
    const report = await apply({
      files: [{ name: "userPins.csv", text: pinsCsv(renamed) }],
      options: { duplicates: { [later]: "merge" } },
    });
    expect(report.counts).toMatchObject({ created: 0, updated: 1 });
    expect(await livePlaces()).toBe(before);
    expect((await listPlaces(db.pool)).some((p) => p.name === "Tamra-la-Neuve")).toBe(true);

    const gone = (await listPlaces(db.pool)).find((p) => p.name === "Chebra")!;
    await runAction(db.pool, owner, "travel.place.remove", { id: gone.id });
    const replay = await previewPinTravelerImport(db.pool, { files: [{ name: "userPins.csv", text: pinsCsv(renamed) }] });
    expect(replay.pins.find((p) => p.name === "Chebra")!.outcome).toBe("removed");
    expect(replay.counts.created).toBe(0);
  });

  it("rapproche un lieu déjà sur la carte par une autre source au lieu de le doubler, et lui rend son état à l'annulation", async () => {
    const { id } = await runAction(db.pool, owner, "travel.place.create", {
      name: "Lisbonne fictive",
      kind: "city",
      countryCode: "PT",
      latitude: 38.72,
      longitude: -9.14,
    });
    const lot = [
      { name: "userPins.csv", text: pinsCsv([["Lisbonne fictive", "PT", "Portugal", 38.7222, -9.1393]]) },
      {
        name: "userTrips.csv",
        text: [
          TRIP_HEADER,
          '"Réveillon","","30 Dec 2024","2 Jan 2025","","","","","","","","",""',
          '"Lisbonne fictive","","30 Dec 2024","2 Jan 2025","3","PT","Portugal","","","38.7222","-9.1393","",""',
        ].join("\n"),
      },
    ];
    const before = await livePlaces();
    const report = await apply({ files: lot });
    expect(report.counts).toMatchObject({ created: 0, matched: 1, tripsCreated: 1 });
    expect(await livePlaces()).toBe(before);
    const place = (await listPlaces(db.pool, { ids: [id] }))[0]!;
    // Un voyage à cheval sur deux années : trois nuits, une seule visite.
    expect([place.firstVisitedOn, place.lastVisitedOn]).toEqual(["2024-12-30", "2025-01-02"]);

    expect(await runAction(db.pool, owner, "travel.import.undo", { id: report.batchId! })).toEqual({
      placesRemoved: 0,
      tripsRemoved: 1,
      placesRestored: 1,
      placesKept: 0,
      tripsKept: 0,
      linksRemoved: 0,
    });
    const restored = (await listPlaces(db.pool, { ids: [id] }))[0]!;
    expect([restored.firstVisitedOn, restored.lastVisitedOn, restored.name]).toEqual([null, null, "Lisbonne fictive"]);
  });

  it("relie au voyage un lieu nommé dans une note, sur confirmation seulement : ni étape, ni nuit, ni visite", async () => {
    const lot = [files()[0]!, files()[2]!];
    const preview = await previewPinTravelerImport(db.pool, { files: lot });
    const mention = preview.trips[0]!.stops[2]!.mentions.find((m) => m.name === "Cabo Azul")!;
    expect(preview.trips[0]).toMatchObject({ outcome: "known" });
    expect(preview.counts.links).toBe(0);

    const report = await apply({ files: lot, options: { mentions: [mention.key] } });
    expect(report.counts).toMatchObject({ created: 0, tripsCreated: 0, links: 1 });
    const tripId = (await listTrips(db.pool, TODAY)).find((t) => t.title === "Tanja → Titwan")!.id;
    expect((await getTrip(db.pool, tripId, TODAY))!.itinerary).toHaveLength(3);
    const cabo = (await listPlaces(db.pool)).find((p) => p.name === "Cabo Azul")!;
    expect(cabo.firstVisitedOn).toBeNull();
    expect(
      await count(`SELECT count(*)::int AS n FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = 'mentions'`, [
        tripId,
        cabo.id,
      ]),
    ).toBe(1);
    // Déjà relié : le même choix ne refait rien.
    const again = await previewPinTravelerImport(db.pool, { files: lot, options: { mentions: [mention.key] } });
    expect(again.trips[0]!.stops[2]!.mentions.find((m) => m.name === "Cabo Azul")!.linked).toBe(true);
    expect(again.counts.links).toBe(0);

    expect(await runAction(db.pool, owner, "travel.import.undo", { id: report.batchId! })).toMatchObject({
      linksRemoved: 1,
      placesRemoved: 0,
      tripsRemoved: 0,
    });
    expect(await count(`SELECT count(*)::int AS n FROM item_links WHERE from_item_id = $1 AND relation = 'mentions'`, [tripId])).toBe(0);
    expect((await listPlaces(db.pool)).some((p) => p.id === cabo.id)).toBe(true);
  });

  it("deux imports simultanés du même fichier ne créent qu'une fois", async () => {
    const lot = [{ name: "userPins.csv", text: pinsCsv([["Simultanée", "IT", "Italy", 45.4, 9.1]]) }];
    const [a, b] = await Promise.all([apply({ files: lot }), apply({ files: lot })]);
    expect([a.counts.created, b.counts.created].sort()).toEqual([0, 1]);
    expect((await listPlaces(db.pool)).filter((p) => p.name === "Simultanée")).toHaveLength(1);
  });

  it("refuse un fichier qui n'est pas un export, et un proche n'importe rien", async () => {
    await expect(apply({ files: [{ name: "notes.csv", text: "a,b\n1,2\n" }] })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      runAction(db.pool, { kind: "member", userId: "proche-fictif", spaces: [] }, "travel.import.apply", { files: files() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("tient 10 000 épingles : aperçu, import, réimport sans doublon", async () => {
    const scratch = await createTestDatabase("atlas10k");
    try {
      const many: Pin[] = Array.from(
        { length: 10_000 },
        (_, i) => [`Point ${i}`, "ES", "Spain", 36 + (i % 100) / 20, -6 + Math.floor(i / 100) / 20] as Pin,
      );
      const lot = [{ name: "userPins.csv", text: pinsCsv(many) }];
      let started = Date.now();
      const preview = await previewPinTravelerImport(scratch.pool, { files: lot });
      const previewMs = Date.now() - started;
      expect(preview.counts.created).toBe(10_000);
      started = Date.now();
      const report = await runAction(scratch.pool, owner, "travel.import.apply", { files: lot, options: { confirmUndated: true } });
      const applyMs = Date.now() - started;
      expect(report.counts.created).toBe(10_000);
      started = Date.now();
      expect((await runAction(scratch.pool, owner, "travel.import.apply", { files: lot })).counts).toMatchObject({
        created: 0,
        known: 10_000,
      });
      console.info(`10 000 épingles — aperçu ${previewMs} ms, import ${applyMs} ms, réimport ${Date.now() - started} ms`);
      expect((await mapData(scratch.pool, TODAY)).pins).toHaveLength(10_000);
    } finally {
      await scratch.drop();
    }
  }, 180_000);
});
