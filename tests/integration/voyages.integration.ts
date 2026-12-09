import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createItem } from "@/lib/items/items";
import { createLogger } from "@/lib/logger";
import { addDays, localDate } from "@/lib/time";
import { runConnectorSync } from "@/connectors/runner";
import { immichConnector } from "@/connectors/immich";
import { createImmichApi } from "@/connectors/immich/api";
import {
  connectImmich,
  disconnectImmich,
  IMMICH_CONNECTOR_ID,
  immichStatus,
  photoThumbnail,
  rereadTripPhotos,
} from "@/connectors/photos-accounts";
import { getConnector } from "@/connectors/store";
import { journalFacts, saveJournal, saveJournalDraft, tripsAwaitingJournal } from "@/domains/travel/journal";
import { mapData } from "@/domains/travel/map";
import { findMapFile, parseRange, readMapBytes } from "@/domains/travel/map-files";
import { isKnownPhoto, listTripPhotos, setTripCover } from "@/domains/travel/photos";
import { createPlace, getPlace, listPlaces, updatePlace, visitedCountries, countriesVisitedBetween } from "@/domains/travel/places";
import {
  addStop,
  createTrip,
  getTrip,
  linkTripTransaction,
  listTrips,
  moveStop,
  recordTripVisits,
  removeStop,
  removeTrip,
  tripChecklist,
  tripSpending,
  tripsCovering,
  unlinkTripTransaction,
  updateTrip,
} from "@/domains/travel/trips";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_IMMICH_KEY, FAKE_IMMICH_WEAK_KEY, FakeImmich } from "../support/fake-immich";

/**
 * Voyages (lot 6, ADR 0030) contre une vraie base et un faux Immich : voyage
 * et checklist, itinéraire, visites et pays découverts, photos lues dans
 * Immich (métadonnées seulement) et leurs lieux, vignettes servies par
 * SYLAS, dépenses reliées, carnet, carte et ses fichiers. Données fictives.
 */
let db: TestDatabase;
let immich: FakeImmich;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const today = localDate();
const factory = (config: { baseUrl: string; apiKey: string }, signal?: AbortSignal) =>
  createImmichApi({ ...config, signal, maxAttempts: 1 });
const count = async (sql: string, values: unknown[] = []) => (await db.pool.query<{ n: number }>(sql, values)).rows[0]!.n;

async function sync() {
  return runConnectorSync(
    db.pool,
    keyring,
    (await getConnector(db.pool, IMMICH_CONNECTOR_ID))!,
    immichConnector(factory),
    logger,
    "manual",
  );
}

beforeAll(async () => {
  db = await createTestDatabase("voyages");
  immich = await new FakeImmich().start();
});

afterAll(async () => {
  await immich?.stop();
  await db?.drop();
});

describe("voyage et checklist", () => {
  it("crée un voyage daté avec la checklist type, reliée par « Prépare »", async () => {
    const id = await createTrip(
      db.pool,
      {
        title: "Lisbonne au printemps",
        destination: "Lisbonne",
        startsOn: addDays(today, 40),
        endsOn: addDays(today, 46),
        budget: 1200,
        checklist: true,
      },
      "owner",
      today,
    );
    const trip = (await getTrip(db.pool, id, today))!;
    expect(trip).toMatchObject({ status: "upcoming", budgetCents: 120_000, currency: "EUR", stops: 0, photos: 0 });
    const checklist = await tripChecklist(db.pool, id);
    expect(checklist).toHaveLength(6);
    expect(checklist[0]).toMatchObject({
      title: "Vérifier la validité des papiers d'identité — Lisbonne au printemps",
      dueOn: addDays(today, 10),
    });
    // Une échéance déjà passée tombe aujourd'hui, jamais dans le passé.
    const soon = await createTrip(
      db.pool,
      { title: "Week-end proche", startsOn: addDays(today, 5), endsOn: addDays(today, 6), checklist: true },
      "owner",
      today,
    );
    expect((await tripChecklist(db.pool, soon)).map((t) => t.dueOn).sort()[0]).toBe(today);
  });

  it("refuse un voyage à moitié daté, ou qui finit avant de commencer", async () => {
    await expect(createTrip(db.pool, { title: "Bancal", startsOn: today }, "owner")).rejects.toThrow();
    await expect(createTrip(db.pool, { title: "À l'envers", startsOn: today, endsOn: addDays(today, -1) }, "owner")).rejects.toThrow();
  });

  it("change les dates, relit les photos et retire un voyage avec son audit", async () => {
    const id = await createTrip(db.pool, { title: "Idée : Écosse" }, "owner");
    expect((await getTrip(db.pool, id))!.status).toBe("idea");
    const fields = await updateTrip(db.pool, id, { startsOn: addDays(today, 100), endsOn: addDays(today, 105), budget: 900 }, "owner");
    expect(fields).toEqual(expect.arrayContaining(["dates", "budget"]));
    expect((await getTrip(db.pool, id))!).toMatchObject({ status: "upcoming", photosSyncedAt: null });
    await removeTrip(db.pool, id, "owner");
    expect(await getTrip(db.pool, id)).toBeNull();
    expect((await listAudit(db.pool, { limit: 5 })).some((a) => a.action === "travel.trip_removed" && a.target === id)).toBe(true);
  });
});

describe("itinéraire, visites et pays découverts", () => {
  it("ajoute, déplace et retire des étapes", async () => {
    const id = (await listTrips(db.pool, today)).find((t) => t.title === "Lisbonne au printemps")!.id;
    const a = await addStop(
      db.pool,
      id,
      { place: { name: "Lisbonne", countryCode: "pt", latitude: 38.7223, longitude: -9.1393 } },
      "owner",
      today,
    );
    const place = (await listPlaces(db.pool)).find((p) => p.name === "Lisbonne")!;
    expect(place).toMatchObject({ countryCode: "PT", source: "manual", firstVisitedOn: null });
    const b = await addStop(
      db.pool,
      id,
      { place: { name: "Sintra", kind: "nature", countryCode: "PT" }, arriveOn: addDays(today, 43) },
      "owner",
      today,
    );
    await addStop(db.pool, id, { placeId: place.id, notes: "Retour par Lisbonne" }, "owner", today);
    await moveStop(db.pool, id, b, "up", "owner");
    let trip = (await getTrip(db.pool, id, today))!;
    expect(trip.itinerary.map((s) => s.name)).toEqual(["Sintra", "Lisbonne", "Lisbonne"]);
    await removeStop(db.pool, id, a, "owner");
    trip = (await getTrip(db.pool, id, today))!;
    expect(trip.itinerary.map((s) => s.name)).toEqual(["Sintra", "Lisbonne"]);
    // Un voyage à venir n'est pas une visite : pas encore de pin, pas de pays.
    expect((await getPlace(db.pool, place.id))!.firstVisitedOn).toBeNull();
    expect((await mapData(db.pool, today)).pins.find((p) => p.id === place.id)).toMatchObject({ visited: false });
  });

  it("note les visites d'un voyage passé et découvre un pays une seule fois", async () => {
    const id = await createTrip(db.pool, { title: "Japon", startsOn: "2026-04-02", endsOn: "2026-04-14" }, "owner", today);
    await addStop(
      db.pool,
      id,
      {
        place: { name: "Tokyo", countryCode: "JP", latitude: 35.6762, longitude: 139.6503 },
        arriveOn: "2026-04-02",
        leaveOn: "2026-04-08",
      },
      "owner",
      today,
    );
    await addStop(db.pool, id, { place: { name: "Kyoto", countryCode: "JP", latitude: 35.0116, longitude: 135.7681 } }, "owner", today);
    const tokyo = (await listPlaces(db.pool)).find((p) => p.name === "Tokyo")!;
    expect(tokyo).toMatchObject({ firstVisitedOn: "2026-04-02", lastVisitedOn: "2026-04-08" });
    const kyoto = (await listPlaces(db.pool)).find((p) => p.name === "Kyoto")!;
    expect(kyoto).toMatchObject({ firstVisitedOn: "2026-04-02", lastVisitedOn: "2026-04-14" });
    const discovered = await listEvents(db.pool, { type: "travel.country_discovered", limit: 10 });
    expect(discovered.map((e) => e.item_id)).toEqual([tokyo.id]);
    expect(discovered[0]!.payload).toEqual({});
    expect(await recordTripVisits(db.pool, id, "owner", today)).toEqual({ discovered: 0 });
    expect(await visitedCountries(db.pool)).toEqual([{ code: "JP", firstVisitedOn: "2026-04-02", lastVisitedOn: "2026-04-14", places: 2 }]);
    expect(await countriesVisitedBetween(db.pool, "2026-01-01", "2026-12-31")).toEqual(["JP"]);
    expect(await countriesVisitedBetween(db.pool, "2025-01-01", "2025-12-31")).toEqual([]);
    expect(await tripsCovering(db.pool, "2026-04-10")).toEqual([{ id, title: "Japon" }]);
  });

  it("garde un lieu saisi : une visite ancienne compte, une visite future non", async () => {
    const old = await createPlace(
      db.pool,
      { name: "Mont Saint-Michel", countryCode: "FR", latitude: 48.636, longitude: -1.5115, visitedOn: "2019-07-14" },
      "owner",
      { today },
    );
    expect((await getPlace(db.pool, old))!.firstVisitedOn).toBe("2019-07-14");
    const future = await createPlace(db.pool, { name: "Reykjavik", countryCode: "IS", visitedOn: addDays(today, 30) }, "owner", { today });
    expect((await getPlace(db.pool, future))!.firstVisitedOn).toBeNull();
    await updatePlace(db.pool, old, { name: "Le Mont-Saint-Michel" }, "owner");
    expect((await getPlace(db.pool, old))!.name).toBe("Le Mont-Saint-Michel");
    await expect(updatePlace(db.pool, old, { latitude: 10 }, "owner")).rejects.toThrow();
  });
});

describe("Immich", () => {
  let porto: string;

  it("refuse un serveur trop ancien ou une clé sans droits, puis branche avec audit", async () => {
    immich.version = { major: 3, minor: 1, patch: 4 };
    await expect(connectImmich(db.pool, keyring, { baseUrl: immich.url, apiKey: FAKE_IMMICH_KEY }, "owner", {}, factory)).rejects.toThrow(
      /trop ancien/,
    );
    immich.version = { major: 3, minor: 4, patch: 0 };
    await expect(
      connectImmich(db.pool, keyring, { baseUrl: immich.url, apiKey: FAKE_IMMICH_WEAK_KEY }, "owner", {}, factory),
    ).rejects.toThrow(/asset\.read et asset\.view/);
    expect(await connectImmich(db.pool, keyring, { baseUrl: immich.url, apiKey: FAKE_IMMICH_KEY }, "owner", {}, factory)).toEqual({
      version: "3.4.0",
    });
    expect(await immichStatus(db.pool)).toMatchObject({ connected: true, enabled: true, baseUrl: immich.url });
    const audit = await listAudit(db.pool, { limit: 5 });
    expect(audit.find((a) => a.action === "photos.immich_connected")?.details).toEqual({ version: "3.4.0" });
    expect(JSON.stringify(audit)).not.toContain(FAKE_IMMICH_KEY);
  });

  it("lit les photos d'un voyage : métadonnées, villes, étapes, couverture", async () => {
    porto = await createTrip(db.pool, { title: "Porto", startsOn: "2026-05-01", endsOn: "2026-05-04" }, "owner", today);
    const asset = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    immich.pageSize = 2;
    immich.assets = [
      // Prise à Porto le 1er mai à 23 h 30 heure locale (22 h 30 UTC) : jour local 1er mai.
      {
        id: asset(1),
        takenAt: "2026-05-01T22:30:00Z",
        localDateTime: "2026-05-01T23:30:00",
        latitude: 41.1496,
        longitude: -8.611,
        city: "Porto",
        state: "Porto",
        country: "Portugal",
      },
      {
        id: asset(2),
        takenAt: "2026-05-02T10:00:00Z",
        localDateTime: "2026-05-02T11:00:00",
        latitude: 41.1408,
        longitude: -8.6114,
        city: "Porto",
        state: "Porto",
        country: "Portugal",
        favorite: true,
      },
      {
        id: asset(3),
        takenAt: "2026-05-03T12:00:00Z",
        localDateTime: "2026-05-03T13:00:00",
        latitude: 41.0,
        longitude: -8.65,
        city: "Vila Nova de Gaia",
        state: "Porto",
        country: "Portugal",
        type: "VIDEO",
      },
      { id: asset(4), takenAt: "2026-05-03T13:00:00Z", localDateTime: "2026-05-03T14:00:00", latitude: 0, longitude: 0 },
      // Écartées : à la corbeille, cachée (vidéo d'une Live Photo), et hors des jours du voyage.
      { id: asset(5), takenAt: "2026-05-02T09:00:00Z", localDateTime: "2026-05-02T10:00:00", trashed: true },
      { id: asset(6), takenAt: "2026-05-02T09:01:00Z", localDateTime: "2026-05-02T10:01:00", visibility: "hidden" },
      {
        id: asset(7),
        takenAt: "2026-05-04T23:30:00Z",
        localDateTime: "2026-05-05T00:30:00",
        city: "Porto",
        country: "Portugal",
        latitude: 41.15,
        longitude: -8.61,
      },
      { id: asset(8), takenAt: "2026-06-01T10:00:00Z", localDateTime: "2026-06-01T12:00:00" },
    ];
    const outcome = await sync();
    expect(outcome.status).toBe("ok");
    const photos = await listTripPhotos(db.pool, porto);
    expect(photos.map((p) => p.assetId)).toEqual([asset(1), asset(2), asset(3), asset(4)]);
    expect(photos[0]).toMatchObject({ localDay: "2026-05-01", city: "Porto", countryCode: "PT" });
    expect(photos[3]).toMatchObject({ latitude: null, longitude: null, countryCode: null });
    // Recherche de la version 3.2 : filtre takenAt, visibilité, curseur ; jamais les anciens paramètres.
    const search = immich.searches.at(-1)!;
    expect(search).toMatchObject({ filter: { visibility: { in: ["timeline", "archive"] } }, withExif: true });
    expect(search).not.toHaveProperty("takenAfter");
    expect(immich.searches.filter((s) => s.cursor).length).toBeGreaterThan(0);

    const trip = (await getTrip(db.pool, porto, today))!;
    expect(trip.coverAssetId).toBe(asset(2));
    // La photo n° 7 (Porto, 5 mai à 0 h 30 heure locale) est au lendemain du retour : comptée, pas rangée.
    expect(trip.edgePhotos).toEqual({ before: 0, after: 1 });
    expect(trip.itinerary.map((s) => [s.name, s.arriveOn, s.leaveOn])).toEqual([
      ["Porto", "2026-05-01", "2026-05-02"],
      ["Vila Nova de Gaia", "2026-05-03", "2026-05-03"],
    ]);
    const places = (await listPlaces(db.pool)).filter((p) => p.source === "immich");
    expect(places.map((p) => p.name).sort()).toEqual(["Porto", "Vila Nova de Gaia"]);
    expect(places.find((p) => p.name === "Porto")).toMatchObject({ countryCode: "PT", firstVisitedOn: "2026-05-01", region: "Porto" });
    const read = (await listEvents(db.pool, { type: "travel.photos_read", limit: 20 })).filter((e) => e.item_id === porto);
    expect(read[0]).toMatchObject({ payload: { photos: 4, places: 2 } });
    // La charge utile ne dit jamais où (le titre se lit par jointure, et disparaît avec l'élément).
    expect(JSON.stringify(read.map((e) => e.payload))).not.toMatch(/Porto|Portugal|PT/);
  });

  it("relit sans doublon, garde la couverture d'Alex et un lieu qu'il a retiré", async () => {
    const asset3 = "00000000-0000-4000-8000-000000000003";
    await setTripCover(db.pool, porto, asset3, "owner");
    await rereadTripPhotos(db.pool, porto, "owner");
    await sync();
    expect(await count(`SELECT count(*)::int AS n FROM places WHERE source = 'immich'`)).toBe(2);
    expect(await count(`SELECT count(*)::int AS n FROM trip_photos WHERE trip_id = $1`, [porto])).toBe(4);
    expect((await getTrip(db.pool, porto, today))!.coverAssetId).toBe(asset3);
    await expect(setTripCover(db.pool, porto, "00000000-0000-4000-8000-000000000099", "owner")).rejects.toThrow(/introuvable/);
  });

  it("compte les photos au bord des dates, puis les range quand Alex élargit le voyage", async () => {
    const edge = await createTrip(db.pool, { title: "Porto au bord", startsOn: "2026-05-02", endsOn: "2026-05-04" }, "owner", today);
    await sync();
    let trip = (await getTrip(db.pool, edge, today))!;
    // La veille (1er mai à Porto) et le lendemain (5 mai à Porto) : comptées, pas rangées.
    expect(trip.photos).toBe(3);
    expect(trip.edgePhotos).toEqual({ before: 1, after: 1 });
    await updateTrip(db.pool, edge, { startsOn: "2026-05-01", endsOn: "2026-05-05" }, "owner");
    expect((await getTrip(db.pool, edge, today))!.edgePhotos).toEqual({ before: 0, after: 0 });
    await sync();
    trip = (await getTrip(db.pool, edge, today))!;
    expect(trip.photos).toBe(5);
    expect(trip.edgePhotos).toEqual({ before: 0, after: 0 });
    await removeTrip(db.pool, edge, "owner");
  });

  it("sert une vignette connue seulement, et jamais autre chose qu'une image", async () => {
    const known = "00000000-0000-4000-8000-000000000001";
    expect(await isKnownPhoto(db.pool, known)).toBe(true);
    const image = await photoThumbnail(db.pool, keyring, known, "thumbnail", factory);
    expect(image?.contentType).toBe("image/webp");
    expect(image!.body.byteLength).toBeGreaterThan(100);
    // Une photo d'Immich qu'aucun voyage ne montre : la route ne sert pas de passe-partout.
    expect(await photoThumbnail(db.pool, keyring, "00000000-0000-4000-8000-000000000008", "thumbnail", factory)).toBeNull();
    expect(await photoThumbnail(db.pool, keyring, "../../api/users", "thumbnail", factory)).toBeNull();
    immich.svgAssets.add(known);
    expect(await photoThumbnail(db.pool, keyring, known, "preview", factory)).toBeNull();
    immich.svgAssets.clear();
  });

  it("passe « à réautoriser » quand Immich refuse la clé, puis se débranche", async () => {
    await rereadTripPhotos(db.pool, porto, "owner");
    immich.apiKey = "cle-revoquee-dans-immich-0123456789";
    const outcome = await sync();
    expect(outcome.status).toBe("error");
    expect((await getConnector(db.pool, IMMICH_CONNECTOR_ID))!.status).toBe("needs_auth");
    immich.apiKey = FAKE_IMMICH_KEY;
    await disconnectImmich(db.pool, "owner");
    expect(await immichStatus(db.pool)).toMatchObject({ connected: false });
    expect((await listAudit(db.pool, { limit: 3 })).some((a) => a.action === "photos.immich_disconnected")).toBe(true);
    // Les métadonnées déjà lues restent rattachées au voyage.
    expect(await count(`SELECT count(*)::int AS n FROM trip_photos WHERE trip_id = $1`, [porto])).toBe(4);
    expect((await rereadTripPhotos(db.pool, porto, "owner")).connected).toBe(false);
  });
});

describe("dépenses du voyage", () => {
  async function transaction(remoteId: string, bookedOn: string, cents: number, payee: string) {
    const item = await createItem(
      db.pool,
      { kind: "transaction", title: payee, source: "actual-perso", externalId: remoteId },
      "connector:actual-perso",
    );
    await db.pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint)
       VALUES ($1, 'actual-perso', $2, 'compte-courant', $3, $4, $5, $2)`,
      [item.id, remoteId, bookedOn, cents, payee],
    );
    return item.id;
  }

  it("propose les dépenses faites pendant le voyage, relie et délie", async () => {
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, context_id, config) VALUES ('actual-perso', 'actual-budget', 'Perso', true, 'perso', '{"budgetName":"Perso"}')`,
    );
    const japan = (await listTrips(db.pool, today)).find((t) => t.title === "Japon")!.id;
    const hotel = await transaction("t1", "2026-04-03", -42_000, "Hôtel fictif de Shinjuku");
    await transaction("t2", "2026-04-20", -1500, "Boulangerie après le voyage");
    await transaction("t3", "2026-04-05", 5000, "Remboursement reçu");
    let spending = await tripSpending(db.pool, japan, today);
    expect(spending.linked).toEqual([]);
    expect(spending.suggestions.map((t) => t.title)).toEqual(["Hôtel fictif de Shinjuku"]);
    await linkTripTransaction(db.pool, japan, hotel, "owner");
    spending = await tripSpending(db.pool, japan, today);
    expect(spending).toMatchObject({ spentCents: 42_000, suggestions: [] });
    await expect(linkTripTransaction(db.pool, japan, japan, "owner")).rejects.toThrow(/transaction introuvable/);
    await unlinkTripTransaction(db.pool, japan, hotel, "owner");
    expect((await tripSpending(db.pool, japan, today)).spentCents).toBe(0);
    await linkTripTransaction(db.pool, japan, hotel, "owner");
  });
});

describe("carnet de voyage", () => {
  it("rassemble les faits, garde le texte d'Alex et ne l'écrase jamais", async () => {
    const japan = (await listTrips(db.pool, today)).find((t) => t.title === "Japon")!.id;
    const facts = await journalFacts(db.pool, japan, [{ category: "Train", title: "Shinkansen Tokyo → Kyoto", day: "2026-04-08" }], today);
    expect(facts).toMatchObject({
      title: "Japon",
      nights: 12,
      spending: { spentCents: 42_000, categories: [{ name: "Sans catégorie", cents: 42_000 }] },
    });
    expect(facts.stops.map((s) => [s.name, s.country])).toEqual([
      ["Tokyo", "Japon"],
      ["Kyoto", "Japon"],
    ]);
    expect(
      await saveJournalDraft(
        db.pool,
        japan,
        "Brouillon de Claude sur le Japon, assez long pour être un texte.",
        "automation:carnet-de-voyage",
        true,
      ),
    ).toBe(true);
    await saveJournal(db.pool, japan, "Mon propre carnet du Japon.", "owner");
    expect(await saveJournalDraft(db.pool, japan, "Un autre brouillon qui ne doit pas passer.", "automation:carnet-de-voyage", true)).toBe(
      false,
    );
    expect((await getTrip(db.pool, japan))!).toMatchObject({ journal: "Mon propre carnet du Japon.", journalSource: "alex" });
    // Un voyage fini depuis peu, sans carnet : candidat de la règle « Carnet de voyage ».
    const recent = await createTrip(
      db.pool,
      { title: "Week-end fini", startsOn: addDays(today, -4), endsOn: addDays(today, -2) },
      "owner",
      today,
    );
    expect((await tripsAwaitingJournal(db.pool, today)).map((t) => t.id)).toEqual([recent]);
  });
});

describe("carte", () => {
  it("montre les lieux visités et prévus avec leurs voyages", async () => {
    const data = await mapData(db.pool, today);
    expect(data.pins.filter((p) => p.visited).map((p) => p.name)).toEqual(
      expect.arrayContaining(["Le Mont-Saint-Michel", "Tokyo", "Kyoto", "Porto", "Vila Nova de Gaia"]),
    );
    expect(data.pins.find((p) => p.name === "Tokyo")!.trips).toEqual([{ id: expect.any(String), title: "Japon" }]);
    expect(data.countries.map((c) => c.code)).toEqual(["FR", "JP", "PT"]);
  });

  it("sert les fichiers de la carte par morceaux, jamais hors de leur dossier", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sylas-carte-"));
    try {
      await writeFile(path.join(dir, "monde.pmtiles"), Buffer.from("PMTiles-fictif-0123456789"));
      await mkdir(path.join(dir, "fonts", "Noto Sans Regular"), { recursive: true });
      await writeFile(path.join(dir, "fonts", "Noto Sans Regular", "0-255.pbf"), Buffer.from([1, 2, 3]));
      await writeFile(path.join(dir, "secret.txt"), "à ne jamais servir");
      const file = (await findMapFile(dir, ["monde.pmtiles"]))!;
      expect(file).toMatchObject({ contentType: "application/vnd.pmtiles", size: 25 });
      const range = parseRange("bytes=0-6", file.size);
      expect(range).toEqual({ start: 0, end: 6 });
      expect((await readMapBytes(file, 0, 6)).toString()).toBe("PMTiles");
      expect(await findMapFile(dir, ["fonts", "Noto Sans Regular", "0-255.pbf"])).toMatchObject({ contentType: "application/x-protobuf" });
      expect(await findMapFile(dir, ["secret.txt"])).toBeNull();
      expect(await findMapFile(dir, ["..", "secret.txt"])).toBeNull();
      expect(await findMapFile(dir, ["fonts", "..", "..", "etc", "passwd"])).toBeNull();
      expect(await findMapFile(undefined, ["monde.pmtiles"])).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
