import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { addShoppingItem, clearDoneShopping, listShopping, setShoppingDone } from "@/domains/health/shopping";
import {
  createShoppingList,
  linkShoppingListEvent,
  listShoppingLists,
  moveShoppingItem,
  removeShoppingList,
  renameShoppingList,
  setShoppingListAisles,
  shoppingListsOfEvent,
} from "@/domains/health/shopping-lists";
import { listEvents } from "@/lib/events/events";
import { createItem } from "@/lib/items/items";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Listes de courses par magasin (ADR 0080) contre une vraie base : créer, ranger, « à ranger »,
 * relier à un rendez-vous d'un calendrier fictif, supprimer. Noms et articles fictifs.
 */
let db: TestDatabase;
let calendar = "";
const now = new Date("2027-03-02T08:00:00Z");

async function event(title: string, start: string, status = "confirmed") {
  const item = await createItem(db.pool, { kind: "event", title }, "owner");
  const startsAt = new Date(start);
  const endsAt = new Date(startsAt.getTime() + 3_600_000);
  await db.pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, recurring, status)
     VALUES ($1, $2, $3, $4, '', $5, $6, false, $7)`,
    [item.id, calendar, `/fictif/${item.id}.ics`, `uid-${item.id}`, startsAt, endsAt, status],
  );
  await db.pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
    item.id,
    startsAt,
    endsAt,
  ]);
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("courses_listes");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-fictif', 'icloud-caldav', 'Agenda fictif', true, '{}') ON CONFLICT DO NOTHING`,
  );
  calendar = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-fictif', 'https://cal.example.test/fictif/', 'Fictif') RETURNING id`,
    )
  ).rows[0]!.id;
});

afterAll(async () => {
  await db?.drop();
});

describe("listes de courses par magasin", () => {
  let market: string;
  let hardware: string;

  it("sans liste, rien ne change : un article ajouté est « à ranger »", async () => {
    expect(await listShoppingLists(db.pool, now)).toEqual([]);
    const item = await addShoppingItem(db.pool, { label: "Bananes fictives" }, "owner");
    expect(item.listId).toBeNull();
  });

  it("créer des listes ; un nom déjà pris, ou celui de « À ranger », est refusé", async () => {
    market = await createShoppingList(db.pool, { name: " Marché fictif " }, "owner");
    hardware = await createShoppingList(db.pool, { name: "Brico fictif" }, "owner");
    await expect(createShoppingList(db.pool, { name: "marché FICTIF" }, "owner")).rejects.toThrow(/déjà ce nom/);
    await expect(createShoppingList(db.pool, { name: "à ranger" }, "owner")).rejects.toThrow(/sans liste/);
    await expect(createShoppingList(db.pool, { name: "  " }, "owner")).rejects.toThrow();
    expect((await listShoppingLists(db.pool, now)).map((l) => [l.name, l.open, l.event])).toEqual([
      ["Brico fictif", 0, null],
      ["Marché fictif", 0, null],
    ]);
  });

  it("ajouter dans une liste, ranger un article, le remettre « à ranger » ; une liste inconnue est refusée", async () => {
    const eggs = await addShoppingItem(db.pool, { label: "Œufs fictifs", quantity: "12", listId: market }, "owner");
    expect(eggs.listId).toBe(market);
    const screws = await addShoppingItem(db.pool, { label: "Vis fictives" }, "owner");
    await moveShoppingItem(db.pool, screws.id, hardware, "owner");
    const bananas = (await listShopping(db.pool)).find((i) => i.label === "Bananes fictives")!;
    await moveShoppingItem(db.pool, bananas.id, market, "owner");
    expect((await listShoppingLists(db.pool, now)).map((l) => [l.name, l.open])).toEqual([
      ["Brico fictif", 1],
      ["Marché fictif", 2],
    ]);
    await moveShoppingItem(db.pool, bananas.id, null, "owner");
    expect((await listShopping(db.pool)).find((i) => i.id === bananas.id)!.listId).toBeNull();
    const unknown = "00000000-0000-4000-8000-000000000000";
    await expect(addShoppingItem(db.pool, { label: "X", listId: unknown }, "owner")).rejects.toThrow(/liste n'existe pas/);
    await expect(moveShoppingItem(db.pool, bananas.id, unknown, "owner")).rejects.toThrow(/introuvable/);
    await expect(moveShoppingItem(db.pool, unknown, market, "owner")).rejects.toThrow();
    // Un article coché ne compte plus dans la liste.
    await setShoppingDone(db.pool, eggs.id, true, "owner");
    expect((await listShoppingLists(db.pool, now)).find((l) => l.id === market)!.open).toBe(0);
    await setShoppingDone(db.pool, eggs.id, false, "owner");
  });

  it("ce que SYLAS ajoute seul (stock bas) arrive sans liste, « à ranger »", async () => {
    // Comme la règle « Rappels de prise et stock » : une ligne posée par SYLAS, sans liste.
    await db.pool.query(`INSERT INTO shopping_list_items (label, added_by) VALUES ('Complément fictif', 'automation')`);
    const row = (await listShopping(db.pool)).find((i) => i.label === "Complément fictif")!;
    expect(row).toMatchObject({ addedBy: "automation", listId: null });
  });

  it("relier une liste à un rendez-vous : sa prochaine date ; le rendez-vous montre la liste et ce qu'il reste à acheter", async () => {
    const trip = await event("Courses fictives", "2027-03-06T09:00:00Z");
    await linkShoppingListEvent(db.pool, market, trip, "owner");
    const list = (await listShoppingLists(db.pool, now)).find((l) => l.id === market)!;
    expect(list.event).toMatchObject({ id: trip, title: "Courses fictives", allDay: false, recurring: false });
    expect(list.event!.start!.toISOString()).toBe("2027-03-06T09:00:00.000Z");
    expect(await shoppingListsOfEvent(db.pool, trip)).toEqual([
      { id: market, name: "Marché fictif", items: [{ label: "Œufs fictifs", quantity: "12" }] },
    ]);
    // Passé : le lien reste, sans date à venir.
    expect((await listShoppingLists(db.pool, new Date("2027-04-01T00:00:00Z"))).find((l) => l.id === market)!.event).toMatchObject({
      id: trip,
      start: null,
    });
    // Un élément qui n'est pas un rendez-vous est refusé.
    const note = await createItem(db.pool, { kind: "note", title: "Note fictive" }, "owner");
    await expect(linkShoppingListEvent(db.pool, hardware, note.id, "owner")).rejects.toThrow(/rendez-vous/);
    // Annulé : il ne s'affiche plus sur la liste.
    await db.pool.query(`UPDATE calendar_events SET status = 'cancelled' WHERE item_id = $1`, [trip]);
    expect((await listShoppingLists(db.pool, now)).find((l) => l.id === market)!.event).toBeNull();
    await db.pool.query(`UPDATE calendar_events SET status = 'confirmed' WHERE item_id = $1`, [trip]);
    await linkShoppingListEvent(db.pool, market, null, "owner");
    expect(await shoppingListsOfEvent(db.pool, trip)).toEqual([]);
  });

  it("renommer ; supprimer renvoie les articles « à ranger » ; par la couche d'actions ; événements sans nom", async () => {
    await renameShoppingList(db.pool, hardware, { name: "Quincaillerie fictive" }, "owner");
    await expect(renameShoppingList(db.pool, hardware, { name: "Marché fictif" }, "owner")).rejects.toThrow(/déjà ce nom/);
    // Se renommer en soi-même, à la casse près, n'est pas un conflit.
    await renameShoppingList(db.pool, hardware, { name: "quincaillerie fictive" }, "owner");
    await removeShoppingList(db.pool, hardware, "owner");
    expect((await listShopping(db.pool)).find((i) => i.label === "Vis fictives")!.listId).toBeNull();
    await expect(removeShoppingList(db.pool, hardware, "owner")).rejects.toThrow(/introuvable/);

    const created = (await runAction(db.pool, { kind: "owner" }, "health.shopping.list.create", { name: "Pharmacie fictive" })) as {
      id: string;
    };
    const added = (await runAction(db.pool, { kind: "owner" }, "health.shopping.add", {
      label: "Pansements fictifs",
      listId: created.id,
    })) as {
      item: { id: string };
    };
    await runAction(db.pool, { kind: "owner" }, "health.shopping.move", { id: added.item.id, listId: null });
    await runAction(db.pool, { kind: "owner" }, "health.shopping.list.remove", { id: created.id });

    const events = JSON.stringify((await listEvents(db.pool, { type: "shopping.list_changed", limit: 200 })).map((e) => e.payload));
    for (const action of ["list_created", "list_renamed", "list_removed", "list_linked", "list_unlinked", "moved"])
      expect(events).toContain(action);
    for (const secret of ["fictif", "Marché", "Brico", "Vis"]) expect(events).not.toContain(secret);
  });

  it("fin des courses : vider ne retire que les articles cochés de la liste choisie", async () => {
    const shop = { id: await createShoppingList(db.pool, { name: "Épicerie fictive" }, "owner") };
    const add = async (label: string, listId: string | null, done: boolean) => {
      const item = await addShoppingItem(db.pool, { label, listId }, "owner");
      if (done) await setShoppingDone(db.pool, item.id, true, "owner");
      return item.id;
    };
    const taken = await add("Riz fictif", shop.id, true);
    const missing = await add("Sel fictif", shop.id, false);
    const loose = await add("Ampoule fictive", null, true);
    const ids = async () => (await listShopping(db.pool)).map((i) => i.id);

    expect(await clearDoneShopping(db.pool, "owner", { list: shop.id })).toBe(1);
    expect(await ids()).not.toContain(taken);
    // Ce qui n'a pas été trouvé reste, comme ce qui est coché ailleurs.
    expect(await ids()).toEqual(expect.arrayContaining([missing, loose]));

    expect(await runAction(db.pool, { kind: "owner" }, "health.shopping.clear", { list: "a-ranger" })).toEqual({
      removed: 1,
      restocked: 0,
    });
    expect(await ids()).not.toContain(loose);
    await expect(runAction(db.pool, { kind: "owner" }, "health.shopping.clear", { list: "ailleurs" })).rejects.toThrow();
    // Sans liste : tout ce qui est coché, comme avant.
    await setShoppingDone(db.pool, missing, true, "owner");
    expect(await clearDoneShopping(db.pool, "owner")).toBe(1);
  });

  it("ordre des rayons par magasin : les rayons choisis d'abord, les autres ensuite ; un rayon inconnu ou en double est refusé", async () => {
    const id = await createShoppingList(db.pool, { name: "Marché du jeudi fictif" }, "owner");
    const of = async () => (await listShoppingLists(db.pool, now)).find((l) => l.id === id)!.aisles;
    const usual = await of();
    expect(usual[0]).toBe("fruits-legumes");

    await setShoppingListAisles(db.pool, id, { aisles: ["boulangerie", "frais"] }, "owner");
    const ordered = await of();
    expect(ordered.slice(0, 2)).toEqual(["boulangerie", "frais"]);
    expect([...ordered].sort()).toEqual([...usual].sort());

    await expect(setShoppingListAisles(db.pool, id, { aisles: ["boulangerie", "boulangerie"] }, "owner")).rejects.toThrow();
    await expect(runAction(db.pool, { kind: "owner" }, "health.shopping.list.aisles", { id, aisles: ["rayon-inventé"] })).rejects.toThrow();
    await runAction(db.pool, { kind: "owner" }, "health.shopping.list.aisles", { id, aisles: [] });
    expect(await of()).toEqual(usual);
    const events = (await listEvents(db.pool, { type: "shopping.list_changed", limit: 200 })).map((e) => e.payload);
    expect(JSON.stringify(events)).toContain("list_ordered");
    expect(JSON.stringify(events)).not.toContain("boulangerie");
  });
});
