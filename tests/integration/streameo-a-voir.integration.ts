import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { addToWatchlist, listWatchlist, removeFromWatchlist, setWatchlistSeen } from "@/domains/streameo/watchlist";
import { listEvents } from "@/lib/events/events";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** « À voir » de Streameo : ajouter, cocher, retirer, contre une vraie base ; les événements ne disent jamais un titre. */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("streameo_a_voir");
});

afterAll(async () => {
  await db?.drop();
});

describe("liste « À voir »", () => {
  it("range ce qui a un soir prévu d'abord, le plus proche en tête", async () => {
    await addToWatchlist(db.pool, { title: "Documentaire fictif", kind: "video", note: "  avant le voyage  " }, "owner");
    await addToWatchlist(db.pool, { title: "Série fictive", kind: "series", plannedOn: "2027-01-09" }, "owner");
    const film = await addToWatchlist(db.pool, { title: "Film fictif", plannedOn: "2027-01-02" }, "owner");
    expect(film).toMatchObject({ kind: "movie", plannedOn: "2027-01-02", note: null, seen: false });
    const list = await listWatchlist(db.pool);
    expect(list.map((w) => w.title)).toEqual(["Film fictif", "Série fictive", "Documentaire fictif"]);
    expect(list[2]!.note).toBe("avant le voyage");
  });

  it("refuse un titre vide, un genre inconnu ou une date mal écrite", async () => {
    await expect(addToWatchlist(db.pool, { title: "  " }, "owner")).rejects.toThrow();
    await expect(addToWatchlist(db.pool, { title: "X", kind: "livre" as never }, "owner")).rejects.toThrow();
    await expect(addToWatchlist(db.pool, { title: "X", plannedOn: "samedi" }, "owner")).rejects.toThrow();
  });

  it("vu passe sous la liste, se décoche, et se retire ; l'événement ne porte pas de titre", async () => {
    const [first] = await listWatchlist(db.pool);
    await setWatchlistSeen(db.pool, first!.id, true, "owner");
    const after = await listWatchlist(db.pool);
    expect(after.at(-1)).toMatchObject({ id: first!.id, seen: true });
    await setWatchlistSeen(db.pool, first!.id, false, "owner");
    expect((await listWatchlist(db.pool))[0]!.id).toBe(first!.id);
    await removeFromWatchlist(db.pool, first!.id, "owner");
    expect((await listWatchlist(db.pool)).some((w) => w.id === first!.id)).toBe(false);
    await expect(removeFromWatchlist(db.pool, first!.id, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setWatchlistSeen(db.pool, "pas-un-identifiant", true, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const events = (await listEvents(db.pool, { limit: 20 })).filter((e) => e.type === "media.watchlist_changed");
    expect(events.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/fictif/i);
  });

  it("passe par la couche d'actions avec les droits d'Alex", async () => {
    const owner = { kind: "owner" } as const;
    const { item } = await runAction(db.pool, owner, "streameo.watchlist.add", { title: "Par action (fictif)", kind: "movie" });
    await runAction(db.pool, owner, "streameo.watchlist.seen", { id: item.id, seen: true });
    expect((await listWatchlist(db.pool)).find((w) => w.id === item.id)?.seen).toBe(true);
    await runAction(db.pool, owner, "streameo.watchlist.remove", { id: item.id });
  });
});
