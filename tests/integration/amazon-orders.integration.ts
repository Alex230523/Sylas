import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { pendingAmazonLines } from "@/domains/inventory/amazon";
import { getObject } from "@/domains/inventory/objects";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Commandes Amazon (lot 20) : l'import remplit une liste à trier, jamais
 * l'inventaire ni les Finances ; un article trié ne revient pas ; l'objet
 * ajouté garde sa date, son prix en euros et sa garantie légale.
 */
let db: TestDatabase;

const HEADER = "Website,Order ID,Order Date,Currency,Unit Price,ASIN,Quantity,Order Status,Product Name";
const CSV = [
  HEADER,
  "Amazon.fr,405-0000001-0000001,2026-03-15T10:22:33Z,EUR,89.99,B0TESTAAAA,1,Closed,Perceuse d'essai",
  "Amazon.fr,405-0000002-0000002,2026-04-02T10:00:00Z,EUR,4.50,B0TESTBBBB,4,Closed,Piles d'essai",
  "Amazon.com,111-0000003-0000003,2025-12-24T09:00:00Z,USD,199.00,B0TESTCCCC,1,Closed,Écran d'essai",
].join("\n");
const owner = { kind: "owner" } as const;

beforeAll(async () => {
  db = await createTestDatabase("amazon");
});

afterAll(async () => {
  await db?.drop();
});

describe("commandes Amazon", () => {
  it("importe une seule fois, puis le tri crée l'objet ou range l'article", async () => {
    const transactionsBefore = (await db.pool.query(`SELECT count(*)::int AS n FROM items WHERE kind = 'transaction'`)).rows[0].n;
    expect(await runAction(db.pool, owner, "inventory.amazon.import", { csv: CSV })).toEqual({
      rows: 3,
      added: 3,
      alreadyKnown: 0,
      cancelled: 0,
      unreadable: 0,
    });
    expect(await runAction(db.pool, owner, "inventory.amazon.import", { csv: CSV })).toMatchObject({ added: 0, alreadyKnown: 3 });
    // Rien n'entre seul dans l'inventaire, ni dans les dépenses (elles viennent de la banque).
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM inventory_objects`)).rows[0].n).toBe(0);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM items WHERE kind = 'transaction'`)).rows[0].n).toBe(transactionsBefore);

    const pending = await pendingAmazonLines(db.pool);
    expect(pending.total).toBe(3);
    expect(pending.lines.map((l) => l.productName)).toEqual(["Piles d'essai", "Perceuse d'essai", "Écran d'essai"]);

    const drill = pending.lines[1]!;
    const { objectId } = await runAction(db.pool, owner, "inventory.amazon.add", { lineId: drill.id });
    expect(await getObject(db.pool, objectId)).toMatchObject({
      name: "Perceuse d'essai",
      notes: "Commande Amazon 405-0000001-0000001",
      purchasedOn: "2026-03-15",
      priceCents: 8999,
      warrantyUntil: "2028-03-15",
    });
    // Le prix en dollars n'est pas recopié comme un prix en euros.
    const screen = pending.lines[2]!;
    const second = await runAction(db.pool, owner, "inventory.amazon.add", { lineId: screen.id });
    expect((await getObject(db.pool, second.objectId))?.priceCents).toBeNull();
    await expect(runAction(db.pool, owner, "inventory.amazon.add", { lineId: drill.id })).rejects.toThrow(/déjà trié/);

    expect(await runAction(db.pool, owner, "inventory.amazon.ignore", { everything: true })).toEqual({ ignored: 1 });
    expect((await pendingAmazonLines(db.pool)).total).toBe(0);
    // Un export plus récent ne repropose pas ce qui est trié.
    expect(await runAction(db.pool, owner, "inventory.amazon.import", { csv: CSV })).toMatchObject({ added: 0 });
    expect((await pendingAmazonLines(db.pool)).total).toBe(0);

    const events = await listEvents(db.pool, { limit: 20 });
    expect(events.find((e) => e.type === "inventory.amazon_imported")?.payload).toEqual({ lines: 0, alreadyKnown: 3 });
    expect(events.filter((e) => e.type === "inventory.amazon_sorted").map((e) => e.payload)).toContainEqual({
      decision: "ignored",
      lines: 1,
    });
    expect(events.find((e) => e.type === "inventory.object_saved")?.payload).toMatchObject({ source: "amazon" });
  });
});
