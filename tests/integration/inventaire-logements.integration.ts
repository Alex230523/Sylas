import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProperty, updateProperty } from "@/domains/finances/properties";
import { createConsumable, getConsumable } from "@/domains/inventory/consumables";
import { adoptUnplaced, listLodgings, lodgingContents, lodgingOf, setLodging } from "@/domains/inventory/lodgings";
import { createObject } from "@/domains/inventory/objects";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Un onglet par logement (30/12/2026) contre une vraie base : les logements sont les deux maisons du plan et les biens
 * de Finances « utilisés par moi » ; un objet ou un consommable se range dans l'un d'eux. Tout est fictif.
 */
let db: TestDatabase;
const owner = "owner" as const;
const ids: Record<string, string> = {};

beforeAll(async () => {
  db = await createTestDatabase("logements");
  ids.studio = await createProperty(db.pool, { name: "Studio fictif", stage: "actif", usedByMe: true, role: "tenant" }, owner);
  ids.rented = await createProperty(db.pool, { name: "Appartement loué fictif", stage: "actif", usedByMe: false }, owner);
  ids.project = await createProperty(db.pool, { name: "Projet fictif", stage: "projet", usedByMe: true }, owner);
  ids.lamp = await createObject(db.pool, { name: "Lampe fictive", room: "Salon", value: 80 }, owner);
  ids.drill = await createObject(db.pool, { name: "Perceuse fictive" }, owner);
  ids.soap = await createConsumable(db.pool, { name: "Savon fictif", quantity: 5, unit: "flacon" }, owner);
});
afterAll(() => db?.drop());

describe("logements de l'inventaire", () => {
  it("les logements : « Chez moi », le Homestead, et les biens en cours que j'utilise — pas ceux que je loue ni les projets", async () => {
    expect((await listLodgings(db.pool)).map((l) => [l.label, l.kind, l.objects, l.consumables])).toEqual([
      ["Chez moi", "site", 0, 0],
      ["Homestead", "site", 0, 0],
      ["Studio fictif", "property", 0, 0],
    ]);
  });

  it("ranger un objet et un consommable ; le contenu d'un logement ; changer d'avis", async () => {
    await setLodging(db.pool, { itemId: ids.lamp!, lodging: ids.studio! }, owner);
    await setLodging(db.pool, { itemId: ids.soap!, lodging: ids.studio! }, owner);
    expect(await lodgingOf(db.pool, ids.lamp!)).toBe(ids.studio);
    expect((await getConsumable(db.pool, ids.soap!))!.lodging).toBe(ids.studio);
    const studio = await lodgingContents(db.pool, ids.studio!);
    expect(studio.objects).toEqual([{ id: ids.lamp, name: "Lampe fictive", room: "Salon", valueCents: 8000 }]);
    expect(studio.consumables).toEqual([{ id: ids.soap, name: "Savon fictif", count: "5 flacons", low: false }]);
    expect(studio.unplaced).toEqual({ objects: 1, consumables: 0 });

    // Un seul logement à la fois : ranger « Chez moi » retire du studio.
    await setLodging(db.pool, { itemId: ids.lamp!, lodging: "home" }, owner);
    expect(await lodgingOf(db.pool, ids.lamp!)).toBe("home");
    expect((await lodgingContents(db.pool, ids.studio!)).objects).toEqual([]);
    expect((await listLodgings(db.pool)).map((l) => l.objects + l.consumables)).toEqual([1, 0, 1]);
    await setLodging(db.pool, { itemId: ids.lamp!, lodging: null }, owner);
    expect(await lodgingOf(db.pool, ids.lamp!)).toBeNull();
    // L'événement dit le genre de logement, jamais lequel.
    const payloads = (await db.pool.query(`SELECT payload FROM events WHERE type = 'inventory.lodging_changed'`)).rows.map((r) =>
      JSON.stringify(r.payload),
    );
    expect(payloads.join(" ")).not.toContain(ids.studio);
  });

  it("refuse ce qui n'est pas un logement : bien loué, projet, inconnu, autre élément", async () => {
    for (const lodging of [ids.rented!, ids.project!, "cave", "00000000-0000-4000-8000-000000000000"]) {
      await expect(setLodging(db.pool, { itemId: ids.lamp!, lodging }, owner)).rejects.toThrow(/logement introuvable/);
      await expect(lodgingContents(db.pool, lodging)).rejects.toThrow(/logement introuvable/);
    }
    await expect(setLodging(db.pool, { itemId: ids.studio!, lodging: "home" }, owner)).rejects.toThrow(/introuvable/);
  });

  it("« Tout ranger ici » ne prend que ce qui n'a pas de logement", async () => {
    expect(await adoptUnplaced(db.pool, { lodging: "home" }, owner)).toEqual({ objects: 2, consumables: 0 });
    expect((await getConsumable(db.pool, ids.soap!))!.lodging).toBe(ids.studio);
    expect(await adoptUnplaced(db.pool, { lodging: "homestead" }, owner)).toEqual({ objects: 0, consumables: 0 });
    expect((await lodgingContents(db.pool, "home")).objects.map((o) => o.name)).toEqual(["Lampe fictive", "Perceuse fictive"]);
  });

  it("un bien que je n'utilise plus perd son onglet ; ses objets ne sont pas perdus", async () => {
    await updateProperty(db.pool, ids.studio!, { usedByMe: false }, owner);
    expect((await listLodgings(db.pool)).map((l) => l.label)).toEqual(["Chez moi", "Homestead"]);
    // Le consommable existe toujours, et son logement se rechoisit.
    expect((await getConsumable(db.pool, ids.soap!))!.name).toBe("Savon fictif");
    await setLodging(db.pool, { itemId: ids.soap!, lodging: "home" }, owner);
    expect((await lodgingContents(db.pool, "home")).consumables.map((c) => c.name)).toEqual(["Savon fictif"]);
  });
});
