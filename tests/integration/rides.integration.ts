import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { listPlaces } from "@/domains/travel/places";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Trajets Uber et Bolt (lot 20) : seules les villes rejoignent la carte ; une
 * ville déjà là (photos, saisie) n'est pas doublée, même sous un autre nom ;
 * un export rejoué ne crée rien ; un lieu retiré ne revient pas.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;

const HEADER = "City,Trip or Order Status,Begin Trip Time,Dropoff Lat,Dropoff Lng,Dropoff Address,Fare Amount,Fare Currency";
const CSV = [
  HEADER,
  'Brussels,COMPLETED,2026-06-01 10:00:00 +0000 UTC,50.85,4.36,"Rue Fictive 2, 1000 Bruxelles, Belgique",12,EUR',
  'Lisbon,COMPLETED,2026-05-02 08:15:00 +0000 UTC,38.71,-9.14,"Rua Exemplo 1, 1100-000 Lisboa, Portugal",12.5,EUR',
  'Lisbon,COMPLETED,2026-05-05 08:15:00 +0000 UTC,38.72,-9.15,"Rua Exemplo 9, 1100-000 Lisboa, Portugal",9,EUR',
].join("\n");

beforeAll(async () => {
  db = await createTestDatabase("trajets");
});

afterAll(async () => {
  await db?.drop();
});

describe("trajets Uber et Bolt", () => {
  it("ajoute les villes nouvelles, élargit les visites des villes connues, sans doublon", async () => {
    const { id: brusselsId } = await runAction(db.pool, owner, "travel.place.create", {
      name: "Bruxelles",
      kind: "city",
      city: "Bruxelles",
      countryCode: "BE",
      latitude: 50.8467,
      longitude: 4.3525,
      visitedOn: "2026-01-10",
    });

    expect(await runAction(db.pool, owner, "travel.rides.import", { text: CSV })).toEqual({
      rides: 3,
      cities: 2,
      newPlaces: 1,
      cancelled: 0,
      unplaced: 0,
    });
    const places = await listPlaces(db.pool);
    expect(places.map((p) => p.name).sort()).toEqual(["Bruxelles", "Lisbon"]);
    const lisbon = places.find((p) => p.name === "Lisbon")!;
    expect(lisbon).toMatchObject({ countryCode: "PT", source: "rides", firstVisitedOn: "2026-05-02", lastVisitedOn: "2026-05-05" });
    expect(places.find((p) => p.id === brusselsId)).toMatchObject({
      source: "manual",
      firstVisitedOn: "2026-01-10",
      lastVisitedOn: "2026-06-01",
    });
    // Aucun montant n'entre dans les Finances.
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM items WHERE kind = 'transaction'`)).rows[0].n).toBe(0);

    expect(await runAction(db.pool, owner, "travel.rides.import", { text: CSV })).toMatchObject({ newPlaces: 0 });
    await runAction(db.pool, owner, "travel.place.remove", { id: lisbon.id });
    expect(await runAction(db.pool, owner, "travel.rides.import", { text: CSV })).toMatchObject({ newPlaces: 0 });
    expect((await listPlaces(db.pool)).map((p) => p.name)).toEqual(["Bruxelles"]);

    const events = await listEvents(db.pool, { limit: 30 });
    expect(events.find((e) => e.type === "travel.rides_imported")?.payload).toEqual({ rides: 3, cities: 2, newPlaces: 0 });
    expect(events.filter((e) => e.type === "travel.country_discovered")).toHaveLength(2);
  });
});
