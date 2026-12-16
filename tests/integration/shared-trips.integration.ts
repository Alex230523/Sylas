import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { setMemberSpaces } from "@/domains/members/members";
import { getTask } from "@/domains/tasks/tasks";
import { getSharedTrip, isSharedTripPhoto, listSharedTrips, tripsForSharing } from "@/domains/travel/shared-trips";
import { saveJournal } from "@/domains/travel/journal";
import { addStop, createTrip, tripChecklist, updateTrip } from "@/domains/travel/trips";
import { addDays, localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'espace « Vacances » des proches (lot 16) contre une vraie base : Alex
 * partage un voyage avec certains proches ; ils en voient l'itinéraire, la
 * checklist et les photos, jamais le budget ni le carnet ni un autre voyage ;
 * en écriture, ils ajoutent et cochent ce qu'il y a à préparer.
 */
let db: TestDatabase;
let shared = "";
let secret = "";
const today = localDate();
const owner = { kind: "owner" } as const;
const camille = { kind: "member", userId: "camille", spaces: [] } as const;
const lea = { kind: "member", userId: "lea", spaces: [] } as const;
const PHOTO = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const OTHER_PHOTO = "1b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";

beforeAll(async () => {
  db = await createTestDatabase("shared_trips");
  for (const id of ["alex", "camille", "lea"]) {
    await db.pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, initcap($1), $1 || '@example.test', false, now(), now())`,
      [id],
    );
  }
  await setMemberSpaces(db.pool, "camille", [{ space: "vacances", level: "write" }], "owner");
  await setMemberSpaces(db.pool, "lea", [{ space: "vacances", level: "write" }], "owner");
  shared = await createTrip(db.pool, { title: "Voyage fictif à Porto", startsOn: addDays(today, 20), endsOn: addDays(today, 25) }, "owner");
  await updateTrip(db.pool, shared, { budget: 1234.56 }, "owner");
  await saveJournal(db.pool, shared, "Carnet secret d'Alex", "owner");
  await addStop(db.pool, shared, { place: { name: "Porto", countryCode: "pt" }, notes: "Arrivée en train" }, "owner");
  secret = await createTrip(db.pool, { title: "Voyage surprise", startsOn: addDays(today, 40), endsOn: addDays(today, 42) }, "owner");
  for (const [trip, asset] of [
    [shared, PHOTO],
    [secret, OTHER_PHOTO],
  ]) {
    await db.pool.query(`INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day) VALUES ($1, $2, now(), $3)`, [
      trip,
      asset,
      today,
    ]);
  }
});
afterAll(async () => {
  await db?.drop();
});

describe("partager un voyage", () => {
  it("Alex seul partage, et seulement avec des proches ; ni une IA ni un proche", async () => {
    await expect(runAction(db.pool, camille, "travel.trip.share", { tripId: shared, userIds: ["camille"] })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "travel.trip.share", { tripId: shared, userIds: ["camille"] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, owner, "travel.trip.share", { tripId: shared, userIds: ["alex"] })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await runAction(db.pool, owner, "travel.trip.share", { tripId: shared, userIds: ["camille", "camille"] });
    const sharing = await tripsForSharing(db.pool);
    expect(sharing.map((t) => [t.title, t.memberIds])).toEqual([
      ["Voyage fictif à Porto", ["camille"]],
      ["Voyage surprise", []],
    ]);
  });
});

describe("ce qu'un proche voit", () => {
  it("les voyages partagés avec lui : itinéraire et photos ; jamais le budget, le carnet ni un autre voyage", async () => {
    expect((await listSharedTrips(db.pool, "camille")).map((t) => t.title)).toEqual(["Voyage fictif à Porto"]);
    expect(await listSharedTrips(db.pool, "lea")).toEqual([]);
    const trip = (await getSharedTrip(db.pool, "camille", shared))!;
    expect(trip.itinerary.map((s) => [s.name, s.notes])).toEqual([["Porto", "Arrivée en train"]]);
    expect(trip.photos.map((p) => p.assetId)).toEqual([PHOTO]);
    const text = JSON.stringify(trip);
    for (const hidden of ["123456", "1234", "budget", "Carnet secret", "journal"]) expect(text).not.toContain(hidden);
    expect(await getSharedTrip(db.pool, "camille", secret)).toBeNull();
    expect(await getSharedTrip(db.pool, "lea", shared)).toBeNull();
    expect(await isSharedTripPhoto(db.pool, "camille", shared, PHOTO)).toBe(true);
    expect(await isSharedTripPhoto(db.pool, "camille", shared, OTHER_PHOTO)).toBe(false);
    expect(await isSharedTripPhoto(db.pool, "camille", secret, OTHER_PHOTO)).toBe(false);
  });
});

describe("ce qu'un proche prépare", () => {
  it("ajoute une chose à préparer (une tâche d'Alex reliée au voyage) et la coche", async () => {
    const { id } = await runAction(db.pool, camille, "travel.shared_checklist.add", { tripId: shared, title: "Réserver le train" });
    expect((await tripChecklist(db.pool, shared)).map((t) => t.title)).toEqual(["Réserver le train"]);
    await runAction(db.pool, camille, "travel.shared_checklist.toggle", { tripId: shared, taskId: id, done: true });
    expect((await getTask(db.pool, id))?.status).toBe("done");
    expect((await getSharedTrip(db.pool, "camille", shared))!.checklist).toEqual([
      { id, title: "Réserver le train", done: true, dueOn: null },
    ]);
    const actors = (await db.pool.query<{ actor: string }>(`SELECT DISTINCT actor FROM events WHERE item_id = $1`, [id])).rows.map(
      (r) => r.actor,
    );
    expect(actors).toEqual(["member:camille"]);
  });

  it("rien sur un voyage qui ne lui est pas partagé, ni sur une tâche qui n'est pas de la checklist", async () => {
    await expect(runAction(db.pool, lea, "travel.shared_checklist.add", { tripId: shared, title: "Intrusion" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(runAction(db.pool, camille, "travel.shared_checklist.add", { tripId: secret, title: "Intrusion" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const unrelated = (await db.pool.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'trip' AND id = $1`, [secret])).rows[0]!.id;
    await expect(
      runAction(db.pool, camille, "travel.shared_checklist.toggle", { tripId: shared, taskId: unrelated, done: true }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("le partage repris, ou le proche retiré, efface l'accès", async () => {
    await runAction(db.pool, owner, "travel.trip.share", { tripId: shared, userIds: [] });
    expect(await listSharedTrips(db.pool, "camille")).toEqual([]);
    await runAction(db.pool, owner, "travel.trip.share", { tripId: shared, userIds: ["camille"] });
    await db.pool.query(`DELETE FROM "user" WHERE id = 'camille'`);
    expect((await db.pool.query(`SELECT 1 FROM trip_members`)).rowCount).toBe(0);
  });
});
