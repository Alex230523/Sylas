import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { getPlace } from "@/domains/travel/places";
import { getTrip, listStops, recordTripVisits, removeTrip } from "@/domains/travel/trips";
import { getWish, listWishes, planWish, saveWish } from "@/domains/travel/wishes";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Souhaits de l'atlas, lot 14, contre une vraie base : noter une envie, la détailler, en faire un voyage, la voir
 * réalisée une fois le voyage vécu, la retirer. Lieux et montants fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
/** Les fonctions du cœur prennent l'acteur tel qu'il s'écrit dans les événements. */
const me = "owner";
const TODAY = "2026-12-25";
const events = async (type: string) =>
  (await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = $1 ORDER BY id`, [type])).rows.map((r) => r.payload);

beforeAll(async () => {
  db = await createTestDatabase("atlas_souhaits");
});
afterAll(async () => {
  await db?.drop();
});

describe("souhaits de voyage", () => {
  let atoll = "";

  it("un nouveau souhait crée un lieu sans visite, avec son détail", async () => {
    atoll = (
      await runAction(db.pool, owner, "travel.wish.create", {
        name: "Atoll Fictif",
        countryCode: "pt",
        priority: 1,
        season: "summer",
        year: 2027,
        days: 8,
        budget: 1200.5,
        saved: 300,
        activities: "  Marcher sur la digue.  ",
      })
    ).id;
    const place = await getPlace(db.pool, atoll);
    expect(place).toMatchObject({ name: "Atoll Fictif", countryCode: "PT", presence: "wishlist", firstVisitedOn: null });
    const wish = await getWish(db.pool, atoll, TODAY);
    expect(wish).toMatchObject({
      stage: "wish",
      priority: 1,
      season: "summer",
      year: 2027,
      days: 8,
      budgetCents: 120_050,
      savedCents: 30_000,
      activities: "Marcher sur la digue.",
      trip: null,
    });
    expect(wish!.wishedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("l'événement ne dit ni le lieu, ni le budget, ni les envies", async () => {
    expect(await events("travel.wish_saved")).toEqual([{ created: true }]);
  });

  it("enregistrer remplace tout le détail : une case vidée est effacée, le jour du souhait reste", async () => {
    await saveWish(db.pool, atoll, { priority: 2, budget: 1500 }, me, "2027-02-01");
    const wish = await getWish(db.pool, atoll, TODAY);
    expect(wish).toMatchObject({
      priority: 2,
      season: null,
      year: null,
      days: null,
      budgetCents: 150_000,
      savedCents: null,
      activities: null,
    });
    expect(wish!.wishedOn).not.toBe("2027-02-01");
    expect(await events("travel.wish_saved")).toEqual([{ created: true }, { created: false }]);
  });

  it("refuse une valeur hors bornes", async () => {
    await expect(runAction(db.pool, owner, "travel.wish.save", { id: atoll, wish: { priority: 4 } })).rejects.toThrow();
    await expect(runAction(db.pool, owner, "travel.wish.save", { id: atoll, wish: { days: 0 } })).rejects.toThrow();
    await expect(runAction(db.pool, owner, "travel.wish.save", { id: atoll, wish: { budget: -1 } })).rejects.toThrow();
  });

  it("un lieu saisi sans visite devient un souhait quand on le détaille ; un lieu visité, non", async () => {
    const plain = (await runAction(db.pool, owner, "travel.place.create", { name: "Brume Fictive" })).id;
    await runAction(db.pool, owner, "travel.wish.save", { id: plain, wish: { priority: 3 } });
    expect((await getPlace(db.pool, plain))!.presence).toBe("wishlist");

    const visited = (await runAction(db.pool, owner, "travel.place.create", { name: "Cime Fictive", visitedOn: "2024-05-01" })).id;
    await expect(runAction(db.pool, owner, "travel.wish.save", { id: visited, wish: { priority: 1 } })).rejects.toThrow(/déjà allé/);
    expect(await getWish(db.pool, visited, TODAY)).toBeNull();
  });

  it("une épingle « souhait » sans détail est dans la liste, cases vides", async () => {
    const pin = (await runAction(db.pool, owner, "travel.place.create", { name: "Dune Fictive" })).id;
    await runAction(db.pool, owner, "travel.place.update", { id: pin, patch: { presence: "wishlist" } });
    const row = (await listWishes(db.pool, TODAY)).find((w) => w.placeId === pin)!;
    expect(row).toMatchObject({ stage: "wish", priority: null, budgetCents: null, wishedOn: null });
  });

  it("en faire un voyage : le voyage porte le nom du lieu, son budget, et ce lieu pour étape", async () => {
    const tripId = await planWish(db.pool, atoll, { startsOn: "2027-07-01", endsOn: "2027-07-09" }, me, TODAY);
    const trip = await getTrip(db.pool, tripId, TODAY);
    expect(trip).toMatchObject({
      title: "Atoll Fictif",
      destination: "Portugal",
      startsOn: "2027-07-01",
      endsOn: "2027-07-09",
      budgetCents: 150_000,
    });
    expect((await listStops(db.pool, tripId)).map((s) => s.placeId)).toEqual([atoll]);
    const wish = await getWish(db.pool, atoll, TODAY);
    expect(wish).toMatchObject({ stage: "planned", plannedOn: TODAY, trip: { id: tripId, title: "Atoll Fictif", startsOn: "2027-07-01" } });
    expect(await events("travel.wish_planned")).toEqual([{ dated: true }]);
    // Le lieu n'est pas visité pour autant.
    expect((await getPlace(db.pool, atoll))!.firstVisitedOn).toBeNull();
  });

  it("un souhait n'a qu'un voyage à la fois ; le voyage retiré, il redevient un souhait qu'on peut replanifier", async () => {
    await expect(planWish(db.pool, atoll, {}, me, TODAY)).rejects.toThrow(/déjà son voyage/);
    const first = (await getWish(db.pool, atoll, TODAY))!.trip!.id;
    await removeTrip(db.pool, first, me);
    expect(await getWish(db.pool, atoll, TODAY)).toMatchObject({ stage: "wish", trip: null });
    const second = await planWish(db.pool, atoll, { startsOn: "2027-07-01", endsOn: "2027-07-09" }, me, TODAY);
    expect(second).not.toBe(first);
  });

  it("le voyage vécu, le souhait est réalisé, avec le jour de la visite", async () => {
    // Le lendemain du retour : le passage du matin note les visites des voyages finis.
    const tripId = (await getWish(db.pool, atoll, TODAY))!.trip!.id;
    await recordTripVisits(db.pool, tripId, me, "2027-07-10");
    const wish = await getWish(db.pool, atoll, "2027-07-10");
    expect(wish).toMatchObject({ stage: "done", visitedOn: "2027-07-01" });
    // Vu d'avant le départ, il reste un voyage prévu : une visite à venir n'en est pas une.
    expect(await getWish(db.pool, atoll, TODAY)).toMatchObject({ stage: "planned", visitedOn: null });
  });

  it("sans dates, « en faire un voyage » crée une idée de voyage", async () => {
    const id = (await runAction(db.pool, owner, "travel.wish.create", { name: "Écluse Fictive" })).id;
    const { id: tripId } = await runAction(db.pool, owner, "travel.wish.plan", { id, plan: {} });
    expect(await getTrip(db.pool, tripId, TODAY)).toMatchObject({ startsOn: null, endsOn: null, budgetCents: null, destination: null });
    expect(await events("travel.wish_planned")).toContainEqual({ dated: false });
    await expect(runAction(db.pool, owner, "travel.wish.plan", { id, plan: { startsOn: "2027-01-02" } })).rejects.toThrow();
  });

  it("un lieu qui n'est pas un souhait ne se planifie pas ainsi", async () => {
    const plain = (await runAction(db.pool, owner, "travel.place.create", { name: "Falaise Fictive" })).id;
    await expect(runAction(db.pool, owner, "travel.wish.plan", { id: plain, plan: {} })).rejects.toThrow(/pas dans tes souhaits/);
  });

  it("un souhait remis « à confirmer » quitte la liste ; redevenu souhait, il retrouve son détail", async () => {
    const id = (await runAction(db.pool, owner, "travel.wish.create", { name: "Havre Fictif", days: 4 })).id;
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { presence: "to_confirm" } });
    expect(await getWish(db.pool, id, TODAY)).toBeNull();
    expect((await listWishes(db.pool, TODAY)).some((w) => w.placeId === id)).toBe(false);
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { presence: "wishlist" } });
    expect(await getWish(db.pool, id, TODAY)).toMatchObject({ stage: "wish", days: 4 });
    // « J'y suis allé », sans date : réalisé, sans jour inventé.
    await runAction(db.pool, owner, "travel.place.update", { id, patch: { presence: "confirmed" } });
    expect(await getWish(db.pool, id, TODAY)).toMatchObject({ stage: "done", visitedOn: null });
  });

  it("retirer un souhait efface son détail et garde le lieu", async () => {
    const id = (await runAction(db.pool, owner, "travel.wish.create", { name: "Gué Fictif", budget: 500 })).id;
    await runAction(db.pool, owner, "travel.wish.remove", { id });
    expect(await getWish(db.pool, id, TODAY)).toBeNull();
    expect(await getPlace(db.pool, id)).toMatchObject({ name: "Gué Fictif", presence: null });
    expect((await db.pool.query(`SELECT 1 FROM travel_wishes WHERE place_id = $1`, [id])).rowCount).toBe(0);
    expect(await events("travel.wish_removed")).toEqual([{}]);
  });
});
