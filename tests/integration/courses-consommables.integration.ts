import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { addShoppingItem, listShopping, setShoppingDone } from "@/domains/health/shopping";
import { createShoppingList, moveShoppingItem } from "@/domains/health/shopping-lists";
import { finishShopping } from "@/domains/inventory/consumable-shopping";
import { createConsumable, getConsumable, moveConsumable, removeConsumable } from "@/domains/inventory/consumables";
import { listEvents } from "@/lib/events/events";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Courses et consommables (ADR 0080) contre une vraie base : sous le seuil, l'article arrive « à ranger » ;
 * à la fin des courses, il remonte en stock. Articles fictifs.
 */
let db: TestDatabase;
const owner = "owner" as const;
const open = async () => (await listShopping(db.pool)).filter((i) => !i.done);
const line = async (label: string) => (await listShopping(db.pool)).find((i) => i.label === label);

beforeAll(async () => {
  db = await createTestDatabase("courses_consommables");
});
afterAll(() => db?.drop());

describe("courses et consommables", () => {
  let filters: string;

  it("sous le seuil : une ligne « à ranger », une seule, posée par SYLAS ; pas avant", async () => {
    filters = await createConsumable(db.pool, { name: "Filtres fictifs", quantity: 4, alertAt: 2 }, owner);
    await moveConsumable(db.pool, filters, { delta: -1 }, owner);
    expect(await open()).toEqual([]);
    await moveConsumable(db.pool, filters, { delta: -1 }, owner);
    expect(await open()).toMatchObject([{ label: "Filtres fictifs", listId: null, addedBy: "automation", consumableId: filters }]);
    // Encore un de moins : toujours une seule ligne.
    await moveConsumable(db.pool, filters, { delta: -1 }, owner);
    expect(await open()).toHaveLength(1);
  });

  it("déjà écrit à la main : pas de doublon ; racheté sans passer par la liste : la ligne de SYLAS s'en va", async () => {
    await addShoppingItem(db.pool, { label: "piles fictives" }, owner);
    const batteries = await createConsumable(db.pool, { name: "Piles fictives", quantity: 1, alertAt: 2 }, owner);
    expect((await open()).filter((i) => i.label.toLowerCase() === "piles fictives")).toMatchObject([
      { addedBy: "owner", consumableId: null },
    ]);
    await removeConsumable(db.pool, batteries, owner);

    await moveConsumable(db.pool, filters, { delta: 5 }, owner);
    expect(await line("Filtres fictifs")).toBeUndefined();
    // La ligne écrite par Alex, elle, ne bouge pas.
    expect(await line("piles fictives")).toBeDefined();
  });

  it("courses finies : le consommable coché remonte en stock et la liste se range, dans la liste choisie seulement", async () => {
    const shop = await createShoppingList(db.pool, { name: "Droguerie fictive" }, owner);
    await moveConsumable(db.pool, filters, { delta: -5 }, owner);
    const item = (await line("Filtres fictifs"))!;
    await moveShoppingItem(db.pool, item.id, shop, owner);

    // Pas encore coché : rien ne remonte.
    await expect(finishShopping(db.pool, owner, { list: shop, restock: [{ id: item.id, count: 3 }] })).rejects.toThrow(
      /consommable du panier/,
    );
    await setShoppingDone(db.pool, item.id, true, owner);
    // Coché, mais pas dans la liste qu'on range.
    await expect(finishShopping(db.pool, owner, { list: "a-ranger", restock: [{ id: item.id, count: 3 }] })).rejects.toThrow();
    // Un article ordinaire ne remet rien en stock.
    const plain = (await line("piles fictives"))!;
    await setShoppingDone(db.pool, plain.id, true, owner);
    await expect(finishShopping(db.pool, owner, { restock: [{ id: plain.id, count: 1 }] })).rejects.toThrow(/consommable du panier/);
    expect(await getConsumable(db.pool, filters)).toMatchObject({ quantity: 1 });

    expect(
      await runAction(db.pool, { kind: "owner" }, "health.shopping.clear", { list: shop, restock: [{ id: item.id, count: 3 }] }),
    ).toEqual({
      removed: 1,
      restocked: 1,
    });
    expect(await getConsumable(db.pool, filters)).toMatchObject({ quantity: 4, low: false });
    expect(await line("Filtres fictifs")).toBeUndefined();
    expect(await line("piles fictives")).toBeDefined();
    // Sans remise en stock : comme avant.
    expect(await runAction(db.pool, { kind: "owner" }, "health.shopping.clear", {})).toEqual({ removed: 1, restocked: 0 });
  });

  it("le consommable supprimé laisse sa ligne comme un article ordinaire ; les événements ne disent aucun nom", async () => {
    await moveConsumable(db.pool, filters, { delta: -2 }, owner);
    expect(await line("Filtres fictifs")).toMatchObject({ consumableId: filters });
    await db.pool.query(`DELETE FROM items WHERE id = $1`, [filters]);
    expect(await line("Filtres fictifs")).toMatchObject({ consumableId: null });
    const events = JSON.stringify((await listEvents(db.pool, { limit: 300 })).map((e) => e.payload));
    for (const secret of ["Filtres", "piles", "fictif"]) expect(events).not.toContain(secret);
  });
});
