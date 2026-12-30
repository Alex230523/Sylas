import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  consumableCount,
  createConsumable,
  getConsumable,
  listConsumables,
  moveConsumable,
  removeConsumable,
  updateConsumable,
} from "@/domains/inventory/consumables";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Consommables (30/12/2026) contre une vraie base : le bouton « -1 », l'alerte sous le seuil de l'article (une fois par
 * épisode, sans le nom dans la notification), le rachat qui referme l'épisode. Articles fictifs.
 */
let db: TestDatabase;
const owner = "owner" as const;
const alerts = async () =>
  (await db.pool.query<{ title: string; body: string; href: string }>(`SELECT title, body, href FROM notifications ORDER BY created_at`))
    .rows;
const events = async (type: string) => Number((await db.pool.query(`SELECT count(*) FROM events WHERE type = $1`, [type])).rows[0].count);

beforeAll(async () => {
  db = await createTestDatabase("consommables");
});
afterAll(() => db?.drop());

describe("consommables", () => {
  it("entamer retire 1 ; sous le seuil, une alerte, une seule ; racheter referme l'épisode", async () => {
    const id = await createConsumable(
      db.pool,
      { name: "Têtes de brosse fictives", quantity: 4, alertAt: 2, unit: "tête", place: "Salle de bain" },
      owner,
    );
    expect(await getConsumable(db.pool, id)).toMatchObject({ quantity: 4, alertAt: 2, low: false, unit: "tête", place: "Salle de bain" });
    expect(await moveConsumable(db.pool, id, { delta: -1 }, owner)).toEqual({ quantity: 3, low: false, alerted: false });
    expect(await alerts()).toEqual([]);

    // Il en reste 2 : c'est le seuil. L'alerte part, sans le nom (l'écran verrouillé de l'iPhone peut l'afficher).
    expect(await moveConsumable(db.pool, id, { delta: -1 }, owner)).toEqual({ quantity: 2, low: true, alerted: true });
    expect(await alerts()).toEqual([
      { title: "Un consommable est presque fini", body: "À racheter : voir Inventaire › Consommables.", href: "/inventaire/consommables" },
    ]);
    // Encore un : toujours sous le seuil, pas de seconde alerte.
    expect(await moveConsumable(db.pool, id, { delta: -1 }, owner)).toEqual({ quantity: 1, low: true, alerted: false });
    expect(await alerts()).toHaveLength(1);
    expect(await events("inventory.consumable_low")).toBe(1);
    expect(await events("inventory.consumable_used")).toBe(3);

    // Racheté : l'épisode se referme ; la prochaine fois sous le seuil, l'alerte repart.
    expect(await moveConsumable(db.pool, id, { delta: 3 }, owner)).toEqual({ quantity: 4, low: false, alerted: false });
    await db.pool.query(`UPDATE notifications SET read_at = now()`);
    await moveConsumable(db.pool, id, { delta: -1 }, owner);
    expect((await moveConsumable(db.pool, id, { delta: -1 }, owner)).alerted).toBe(true);
    expect(await alerts()).toHaveLength(2);
    // Les événements ne disent ni le nom ni ce qu'il reste.
    const payloads = (await db.pool.query(`SELECT payload FROM events WHERE type LIKE 'inventory.consumable_%'`)).rows.map((r) =>
      JSON.stringify(r.payload),
    );
    expect(payloads.join(" ")).not.toMatch(/brosse|Salle/i);
  });

  it("on ne descend pas sous zéro ; à zéro, l'alerte dit « fini »", async () => {
    const id = await createConsumable(db.pool, { name: "Flacon fictif", quantity: 1, alertAt: 0, unit: "flacon" }, owner);
    expect(await moveConsumable(db.pool, id, { delta: -1 }, owner)).toEqual({ quantity: 0, low: true, alerted: true });
    expect((await alerts()).at(-1)!.title).toBe("Un consommable est fini");
    await expect(moveConsumable(db.pool, id, { delta: -1 }, owner)).rejects.toThrow(/Il n'en reste plus/);
    expect((await getConsumable(db.pool, id))!.quantity).toBe(0);
    await expect(moveConsumable(db.pool, id, { delta: 0 }, owner)).rejects.toThrow();
  });

  it("le seuil est propre à chaque article : le changer déclenche ou referme l'alerte ; vide, jamais d'alerte", async () => {
    const before = (await alerts()).length;
    const id = await createConsumable(db.pool, { name: "Piles fictives", quantity: 3, alertAt: null }, owner);
    await moveConsumable(db.pool, id, { delta: -3 }, owner);
    expect(await alerts()).toHaveLength(before);
    expect(await getConsumable(db.pool, id)).toMatchObject({ quantity: 0, alertAt: null, low: false });
    // Alex règle le seuil à 1 alors qu'il n'en reste aucun : l'alerte part tout de suite.
    await updateConsumable(db.pool, id, { alertAt: 1 }, owner);
    expect(await alerts()).toHaveLength(before + 1);
    // Le stock corrigé à la main referme l'épisode.
    await updateConsumable(db.pool, id, { quantity: 6, name: "Piles fictives AA" }, owner);
    expect(await getConsumable(db.pool, id)).toMatchObject({ name: "Piles fictives AA", quantity: 6, alertAt: 1, low: false });
    expect((await db.pool.query(`SELECT low_notified_at FROM consumables WHERE item_id = $1`, [id])).rows[0].low_notified_at).toBeNull();
    // Créé déjà sous son seuil (deux par défaut) : prévenu d'emblée.
    await createConsumable(db.pool, { name: "Savon fictif", quantity: 1 }, owner);
    expect(await alerts()).toHaveLength(before + 2);
  });

  it("la liste met d'abord ce qu'il faut racheter ; ne plus suivre retire l'article sans effacer son histoire", async () => {
    const list = await listConsumables(db.pool);
    expect(list.map((c) => c.low)).toEqual([...list.map((c) => c.low)].sort((a, b) => Number(b) - Number(a)));
    const id = list.find((c) => c.name === "Savon fictif")!.id;
    await removeConsumable(db.pool, id, owner);
    expect(await getConsumable(db.pool, id)).toBeNull();
    expect((await listConsumables(db.pool)).some((c) => c.id === id)).toBe(false);
    await expect(moveConsumable(db.pool, id, { delta: -1 }, owner)).rejects.toThrow(/introuvable/);
    expect(
      (await db.pool.query(`SELECT 1 FROM audit_log WHERE action = 'inventory.consumable_removed' AND target = $1`, [id])).rowCount,
    ).toBe(1);
  });

  it("dit une quantité avec le mot de l'article", () => {
    expect([
      consumableCount(1, "flacon"),
      consumableCount(3, "flacon"),
      consumableCount(2, null),
      consumableCount(2, "tubes"),
      consumableCount(0, "boîte"),
    ]).toEqual(["1 flacon", "3 flacons", "2 unités", "2 tubes", "0 boîte"]);
  });
});
