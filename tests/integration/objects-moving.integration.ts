import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listEvents } from "@/lib/events/events";
import { listShelves, setShelfLayout, updateShelf } from "@/domains/homestead/furniture";
import { createPart, getPart, updateHomeTerrain, updatePart } from "@/domains/homestead/plan";
import { createBook } from "@/domains/inventory/books";
import { createCategory, listCategories, removeCategory, resolveCategory, updateCategory } from "@/domains/inventory/categories";
import {
  applyShelving,
  furnitureFronts,
  furnitureOfObject,
  furnitureView,
  libraryView,
  movingPlanView,
  placeItem,
  placesOf,
  shelvingProposal,
  unplaceItem,
} from "@/domains/inventory/library";
import { createObject, getObject, listObjects, updateObject } from "@/domains/inventory/objects";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Lot 12B (ADR 0040) contre une vraie base : catégories à deux niveaux,
 * mesures des objets, objets posés sur les étagères et les dessus, formes des
 * meubles et meuble qui est un objet, pré-tri qui garde les objets, plan de
 * déménagement. Données fictives.
 */
let db: TestDatabase;
let salon: string;
let homeCase: string;
let room: string;
let thereCase: string;
const sub = async (code: string, name: string) =>
  (
    await db.pool.query<{ id: string }>(
      `SELECT c.id FROM object_categories c JOIN object_categories p ON p.id = c.parent_id WHERE p.code = $1 AND c.name = $2`,
      [code, name],
    )
  ).rows[0]!.id;

beforeAll(async () => {
  db = await createTestDatabase("objects_moving");
  await updateHomeTerrain(db.pool, { width: 14, depth: 10 }, "owner");
  const flat = await createPart(db.pool, { site: "home", kind: "building", name: "Appartement fictif", x: 1, y: 1, w: 12, d: 8 }, "owner");
  salon = await createPart(db.pool, { site: "home", kind: "room", name: "Salon fictif", parentId: flat, x: 1, y: 1, w: 6, d: 5 }, "owner");
  homeCase = await createPart(
    db.pool,
    {
      site: "home",
      kind: "furniture",
      name: "Bibliothèque",
      parentId: salon,
      x: 1.2,
      y: 1.2,
      w: 0.8,
      d: 0.32,
      h: 1,
      layout: { columns: 1, rows: 3 },
    },
    "owner",
  );
  const kiosk = await createPart(db.pool, { kind: "kiosk", name: "Kiosque fictif", x: 10, y: 10 }, "owner");
  room = kiosk;
  thereCase = await createPart(
    db.pool,
    {
      kind: "furniture",
      name: "Grande bibliothèque",
      parentId: kiosk,
      x: 10.5,
      y: 10.5,
      w: 0.8,
      d: 0.3,
      h: 2,
      layout: { columns: 1, rows: 6 },
    },
    "owner",
  );
});

afterAll(async () => {
  await db?.drop();
});

describe("catégories à deux niveaux", () => {
  it("part des catégories du lot 8, plus Antiquité et Utilitaire, avec leurs sous-catégories", async () => {
    const tree = await listCategories(db.pool);
    expect(tree.map((t) => t.code)).toEqual(expect.arrayContaining(["antiquite", "art", "utilitaire", "mobilier", "autre"]));
    expect(tree.find((t) => t.code === "antiquite")!.children.map((c) => c.name)).toContain("Horlogerie");
    expect(tree.find((t) => t.code === "utilitaire")!.children.map((c) => c.name)).toEqual(["Cuisine", "Ménage", "Rangement", "Jardin"]);
  });

  it("un objet garde le code de sa catégorie de premier niveau, et son chemin", async () => {
    const id = await createObject(db.pool, { name: "Pendule fictive", categoryId: await sub("antiquite", "Horlogerie") }, "owner");
    const object = (await getObject(db.pool, id))!;
    expect(object).toMatchObject({ category: "antiquite", categoryPath: "Antiquité › Horlogerie" });
    // Sans identifiant : le code d'origine (import, wishlist) donne la catégorie.
    expect((await resolveCategory(db.pool, { category: "outil" })).code).toBe("outil");
    // Filtrer par une catégorie prend aussi ses sous-catégories.
    const antiquite = (await listCategories(db.pool)).find((t) => t.code === "antiquite")!.id;
    expect((await listObjects(db.pool, { categoryId: antiquite })).map((o) => o.id)).toEqual([id]);
    await updateObject(db.pool, id, { name: "Pendule fictive", fragile: true, widthCm: 28, heightCm: 40, depthCm: 14 }, "owner");
    expect(await getObject(db.pool, id)).toMatchObject({ fragile: true, widthCm: 28, heightCm: 40, depthCm: 14 });
  });

  it("se crée, se renomme, refuse un troisième niveau et un doublon, et ne perd jamais un objet au retrait", async () => {
    const gaming = await createCategory(db.pool, { name: "Rétro fictif" }, "owner");
    const consoles = await createCategory(db.pool, { name: "Consoles", parentId: gaming }, "owner");
    await expect(createCategory(db.pool, { name: "Trop profond", parentId: consoles }, "owner")).rejects.toThrow(/deux niveaux/);
    await expect(createCategory(db.pool, { name: "consoles", parentId: gaming }, "owner")).rejects.toThrow(/existe déjà/);
    await updateCategory(db.pool, consoles, { name: "Consoles de salon" }, "owner");
    const object = await createObject(db.pool, { name: "Console fictive", categoryId: consoles }, "owner");
    expect((await getObject(db.pool, object))!.categoryPath).toBe("Rétro fictif › Consoles de salon");
    // Retirer la sous-catégorie : l'objet remonte dans sa catégorie.
    expect(await removeCategory(db.pool, consoles, "owner")).toEqual({ moved: 1 });
    expect((await getObject(db.pool, object))!.categoryPath).toBe("Rétro fictif");
    // Retirer la catégorie : il va dans « Autre ».
    await removeCategory(db.pool, gaming, "owner");
    expect(await getObject(db.pool, object)).toMatchObject({ category: "autre", categoryPath: "Autre" });
    const autre = (await listCategories(db.pool)).find((t) => t.code === "autre")!.id;
    await expect(removeCategory(db.pool, autre, "owner")).rejects.toThrow(/elle reste/);
    const events = await listEvents(db.pool, { type: "inventory.categories_changed" });
    expect(events.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/Rétro|Consoles/);
  });
});

describe("objets dans les meubles", () => {
  let vase: string;
  let book: string;
  it("un objet se range comme un livre : sa largeur compte, ses voisins se resserrent", async () => {
    vase = await createObject(db.pool, { name: "Vase fictif", widthCm: 20, heightCm: 25, fragile: true }, "owner");
    book = (await createBook(db.pool, { title: "Livre fictif", authors: ["Auteur Fictif"], pages: 200, genre: "novel" }, "owner")).id;
    const [top] = await listShelves(db.pool, { partIds: [homeCase] });
    await placeItem(db.pool, { itemId: book, shelfId: top!.id }, "owner");
    expect(await placeItem(db.pool, { itemId: vase, shelfId: top!.id, position: 0 }, "owner")).toBe(0);
    const view = (await furnitureView(db.pool, homeCase))!;
    const shelf = view.shelves.find((s) => s.id === top!.id)!;
    expect(shelf.books.map((b) => [b.kind, b.title])).toEqual([
      ["object", "Vase fictif"],
      ["book", "Livre fictif"],
    ]);
    expect(shelf.fill.usedMm).toBe(Math.round(200 + shelf.books[1]!.thicknessMm));
    expect(view.furniture).toMatchObject({ books: 1, objects: 1, style: "bookcase" });
    const fronts = await furnitureFronts(db.pool, "home");
    expect(fronts[homeCase]!.find((f) => f.row === 0)!.spines[0]).toMatchObject({ object: true, mm: 200 });
    expect((await placesOf(db.pool, vase))[0]).toMatchObject({ site: "home", shelf: "Étagère 1", position: 0 });
    const lib = await libraryView(db.pool, "home");
    expect(lib.placedObjects).toBe(1);
    expect(lib.unplacedObjects.map((o) => o.title)).toContain("Pendule fictive");
  });

  it("le pré-tri ne déplace jamais un objet, même en reprenant tout", async () => {
    const proposal = await shelvingProposal(db.pool, { site: "home", keepPlaced: false });
    expect(proposal.placements.map((p) => p.bookId)).not.toContain(vase);
    await applyShelving(db.pool, { site: "home", keepPlaced: false }, "owner");
    const place = (await placesOf(db.pool, vase))[0]!;
    expect(place).toMatchObject({ furnitureId: homeCase, row: 0, position: 0 });
    const view = (await furnitureView(db.pool, homeCase))!;
    // Les rangs restent sans trou : l'objet en tête, les livres après.
    for (const s of view.shelves) expect(s.books.length).toBeLessThanOrEqual(10);
    expect(view.shelves[0]!.books[0]!.id).toBe(vase);
  });

  it("une table n'a que son dessus ; un meuble change de forme ; une commode se découpe à sa façon", async () => {
    const table = await createPart(
      db.pool,
      {
        site: "home",
        kind: "furniture",
        furnitureStyle: "table",
        name: "Table fictive",
        parentId: salon,
        x: 3,
        y: 3,
        w: 1.6,
        d: 0.9,
        h: 0.75,
      },
      "owner",
    );
    const top = await listShelves(db.pool, { partIds: [table] });
    expect(top).toHaveLength(1);
    expect(top[0]).toMatchObject({ widthCm: 160, heightCm: 60, depthCm: 90 });
    await expect(setShelfLayout(db.pool, table, { columns: 2, rows: 3 }, "owner")).rejects.toThrow(/que son dessus/);
    // La hauteur libre réglée par Alex survit à un redimensionnement.
    await updateShelf(db.pool, top[0]!.id, { heightCm: 80 }, "owner");
    await updatePart(db.pool, table, { w: 1.8 }, "owner");
    expect((await listShelves(db.pool, { partIds: [table] }))[0]).toMatchObject({ widthCm: 180, heightCm: 80 });
    // Devenue commode : sa découpe proposée.
    await updatePart(db.pool, table, { furnitureStyle: "cabinet" }, "owner");
    expect(await listShelves(db.pool, { partIds: [table] })).toHaveLength(6);
    expect((await getPart(db.pool, table))!.furnitureStyle).toBe("cabinet");
    // Une partie qui n'est pas un meuble n'a pas de forme.
    await expect(updatePart(db.pool, salon, { furnitureStyle: "table" }, "owner")).rejects.toThrow(/seul un meuble/);
  });

  it("un meuble peut être un objet de l'inventaire, une fois par maison ; il quitte alors les étagères", async () => {
    const commode = await createObject(
      db.pool,
      { name: "Commode fictive", categoryId: await sub("antiquite", "Mobilier ancien") },
      "owner",
    );
    const [shelf] = await listShelves(db.pool, { partIds: [homeCase] });
    await placeItem(db.pool, { itemId: commode, shelfId: shelf!.id }, "owner");
    const home = await createPart(
      db.pool,
      {
        site: "home",
        kind: "furniture",
        furnitureStyle: "cabinet",
        objectId: commode,
        name: "Commode du salon",
        parentId: salon,
        x: 4,
        y: 1.2,
      },
      "owner",
    );
    expect(await placesOf(db.pool, commode)).toEqual([]);
    expect((await getPart(db.pool, home))!).toMatchObject({ objectId: commode, objectName: "Commode fictive", furnitureStyle: "cabinet" });
    await expect(placeItem(db.pool, { itemId: commode, shelfId: shelf!.id }, "owner")).rejects.toThrow(/meuble du plan/);
    await expect(
      createPart(db.pool, { site: "home", kind: "furniture", objectId: commode, name: "Doublon", parentId: salon, x: 5, y: 3 }, "owner"),
    ).rejects.toThrow(/déjà un autre meuble/);
    const there = await createPart(
      db.pool,
      { kind: "furniture", furnitureStyle: "cabinet", objectId: commode, name: "Commode prévue", parentId: room, x: 11, y: 11 },
      "owner",
    );
    expect((await furnitureOfObject(db.pool, commode)).map((f) => f.site)).toEqual(["home", "homestead"]);
    // Un objet qui est un meuble ne figure plus parmi les objets « à ranger ».
    expect((await libraryView(db.pool, "home")).unplacedObjects.map((o) => o.id)).not.toContain(commode);
    await updatePart(db.pool, there, { objectId: null }, "owner");
    expect(await furnitureOfObject(db.pool, commode)).toHaveLength(1);
    await updatePart(db.pool, there, { objectId: commode }, "owner");
  });
});

describe("plan de déménagement", () => {
  it("met en cartons ce qui a une place dans les deux maisons, emballe seuls les fragiles, liste le reste", async () => {
    const shelves = await listShelves(db.pool, { partIds: [thereCase] });
    const vase = (await listObjects(db.pool, { q: "Vase fictif" }))[0]!.id;
    const book = (await db.pool.query<{ id: string }>(`SELECT id FROM items WHERE title = 'Livre fictif'`)).rows[0]!.id;
    await placeItem(db.pool, { itemId: book, shelfId: shelves[0]!.id }, "owner");
    await placeItem(db.pool, { itemId: vase, shelfId: shelves[1]!.id }, "owner");
    const poster = await createObject(db.pool, { name: "Affiche fictive", widthCm: 70, heightCm: 100, depthCm: 3 }, "owner");
    const [homeShelf] = await listShelves(db.pool, { partIds: [homeCase] });
    await placeItem(db.pool, { itemId: poster, shelfId: homeShelf!.id }, "owner");
    await placeItem(db.pool, { itemId: poster, shelfId: shelves[2]!.id }, "owner");
    const stay = (await createBook(db.pool, { title: "Livre qui reste", authors: ["Auteur Fictif"], pages: 100 }, "owner")).id;
    await placeItem(db.pool, { itemId: stay, shelfId: homeShelf!.id }, "owner");

    const plan = await movingPlanView(db.pool);
    const fragile = plan.cartons.filter((c) => c.fragile);
    expect(fragile.map((c) => c.items.map((i) => i.title))).toEqual([["Vase fictif"]]);
    expect(plan.cartons.find((c) => !c.fragile)!).toMatchObject({
      from: "Bibliothèque — Salon fictif",
      to: "Grande bibliothèque — Kiosque fictif",
    });
    expect(plan.loose.map((l) => l.title)).toEqual(["Affiche fictive"]);
    expect(plan.noDestination.map((n) => n.title)).toContain("Livre qui reste");
    expect(plan.furniture).toEqual([
      {
        objectId: expect.any(String),
        name: "Commode fictive",
        from: "Commode du salon — Salon fictif",
        to: "Commode prévue — Kiosque fictif",
      },
    ]);
    // Retirer la place prévue : le livre n'a plus de destination.
    await unplaceItem(db.pool, { itemId: book, site: "homestead" }, "owner");
    expect((await movingPlanView(db.pool)).noDestination.map((n) => n.title)).toContain("Livre fictif");
  });
});
