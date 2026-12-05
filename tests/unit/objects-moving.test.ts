import { describe, expect, it } from "vitest";
import { defaultLayout } from "@/domains/homestead/furniture";
import { FURNITURE_STYLE_IDS, FURNITURE_STYLES } from "@/domains/homestead/plan-format";
import { categoryGroups, categoryPaths, type ObjectCategoryNode } from "@/domains/inventory/categories";
import {
  objectFootprint,
  proposeShelving,
  shelfName,
  surfaceCell,
  SURFACE_FREE_CM,
  UNKNOWN_OBJECT_WIDTH_MM,
  type ShelvingShelf,
} from "@/domains/inventory/library-format";
import { CARTON_CAPACITY_MM, movingPlan, type MovingItem, type MovingPlace } from "@/domains/inventory/moving-format";

/** Lot 12B (ADR 0040) : objets sur les étagères, formes des meubles, catégories, déménagement. Données fictives. */

describe("place d'un objet sur une étagère", () => {
  it("prend sa largeur, ou une estimation prudente", () => {
    expect(objectFootprint({ widthCm: 28, heightCm: 40 })).toEqual({ widthMm: 280, heightCm: 40, estimated: false });
    const unknown = objectFootprint({ widthCm: null, heightCm: null });
    expect(unknown.widthMm).toBe(UNKNOWN_OBJECT_WIDTH_MM);
    expect(unknown.estimated).toBe(true);
  });
});

describe("formes des meubles", () => {
  it("une commode a deux ou trois étagères intérieures ; une table, un siège, un lit n'ont qu'un dessus", () => {
    expect(defaultLayout({ w: 1.2, h: 0.9 }, "cabinet")).toEqual({ columns: 2, rows: 2 });
    expect(defaultLayout({ w: 1.2, h: 1.8 }, "cabinet").rows).toBe(3);
    for (const style of ["table", "seat", "bed", "other"] as const)
      expect(defaultLayout({ w: 2, h: 0.75 }, style)).toEqual({ columns: 1, rows: 1 });
    expect(defaultLayout({ w: 1.6, h: 2 })).toEqual({ columns: 2, rows: 6 });
  });

  it("le dessus prend toute la surface, avec 60 cm libres au-dessus", () => {
    expect(surfaceCell({ w: 1.8, d: 0.85 })).toEqual({ col: 0, row: 0, widthCm: 180, heightCm: SURFACE_FREE_CM, depthCm: 85 });
    expect(shelfName({ col: 0, row: 0 }, 1, true)).toBe("Dessus");
  });

  it("chaque forme a ses mesures de départ", () => {
    for (const id of FURNITURE_STYLE_IDS) expect(FURNITURE_STYLES[id].w).toBeGreaterThan(0);
    expect(FURNITURE_STYLES.bookcase.surface).toBe(false);
    expect(FURNITURE_STYLES.table.surface).toBe(true);
  });
});

describe("le pré-tri garde les objets en place", () => {
  const shelf = (id: string, row: number, widthCm = 30): ShelvingShelf => ({
    id,
    furnitureOrder: 0,
    col: 0,
    row,
    widthCm,
    heightCm: 30,
    genre: null,
  });
  const book = (id: string, mm: number) => ({
    id,
    title: id,
    authors: ["A"],
    genre: "novel" as const,
    thicknessMm: mm,
    heightCm: 20,
    shelfId: null,
  });

  it("compte la place d'un objet et pose les livres après lui", () => {
    // 300 mm d'étagère, une pendule de 280 mm : il reste 20 mm, le livre de 25 mm va sur l'étagère suivante.
    const p = proposeShelving([shelf("a", 0), shelf("b", 1)], [book("l1", 25)], {
      keepPlaced: true,
      fixed: [{ shelfId: "a", widthMm: 280 }],
    });
    expect(p.placements).toEqual([{ bookId: "l1", shelfId: "b", position: 0 }]);
  });

  it("une étagère qui porte un objet n'est plus « libre » pour recevoir un genre, mais garde sa place", () => {
    const p = proposeShelving([shelf("a", 0)], [book("l1", 20)], { keepPlaced: true, fixed: [{ shelfId: "a", widthMm: 100 }] });
    expect(p.placements).toEqual([]);
    expect(p.unplaced).toEqual([{ bookId: "l1", reason: "no_room" }]);
  });
});

describe("catégories à deux niveaux", () => {
  const tree: ObjectCategoryNode[] = [
    {
      id: "a",
      name: "Antiquité",
      code: "antiquite",
      parentId: null,
      count: 3,
      children: [{ id: "a1", name: "Horlogerie", code: null, parentId: "a", count: 2, children: [] }],
    },
    { id: "z", name: "Autre", code: "autre", parentId: null, count: 0, children: [] },
  ];
  it("donne le chemin de chaque catégorie et les groupes d'un menu", () => {
    expect(categoryPaths(tree).get("a1")).toBe("Antiquité › Horlogerie");
    expect(categoryGroups(tree)).toEqual([
      { id: "a", label: "Antiquité", children: [{ id: "a1", label: "Horlogerie" }] },
      { id: "z", label: "Autre", children: [] },
    ]);
  });
});

describe("plan de déménagement", () => {
  const place = (
    furnitureId: string,
    furnitureName: string,
    row: number,
    position: number,
    roomName: string | null = null,
  ): MovingPlace => ({
    furnitureId,
    furnitureName,
    roomName,
    shelfLabel: `Étagère ${row + 1}`,
    col: 0,
    row,
    position,
  });
  const item = (id: string, over: Partial<MovingItem> = {}): MovingItem => ({
    id,
    kind: "book",
    title: id,
    widthMm: 30,
    heightCm: 22,
    depthCm: null,
    fragile: false,
    from: place("salon", "Bibliothèque", 0, 0, "Salon"),
    to: place("grande", "Grande bibliothèque", 0, 0, "Salle de lecture"),
    ...over,
  });

  it("met les livres en cartons de ~70 cm de dos, sans jamais mélanger deux destinations", () => {
    const books = Array.from({ length: 30 }, (_, i) =>
      item(`l${i}`, { to: place("grande", "Grande bibliothèque", 0, i, "Salle de lecture") }),
    );
    const other = item("x", { to: place("petite", "Petite étagère", 0, 0) });
    const plan = movingPlan([...books, other]);
    // 30 × 30 mm = 900 mm : deux cartons vers la grande bibliothèque, un vers la petite.
    expect(plan.cartons.map((c) => [c.to, c.items.length])).toEqual([
      ["Grande bibliothèque — Salle de lecture", 23],
      ["Grande bibliothèque — Salle de lecture", 7],
      ["Petite étagère", 1],
    ]);
    expect(plan.cartons.every((c) => c.usedMm <= CARTON_CAPACITY_MM)).toBe(true);
    expect(plan.cartons.map((c) => c.number)).toEqual([1, 2, 3]);
    expect(plan.totals).toMatchObject({ cartons: 3, books: 31, objects: 0 });
  });

  it("range chaque carton dans l'ordre d'arrivée (étagère, puis rang)", () => {
    const plan = movingPlan([
      item("c", { to: place("grande", "Grande bibliothèque", 1, 0) }),
      item("a", { to: place("grande", "Grande bibliothèque", 0, 1) }),
      item("b", { to: place("grande", "Grande bibliothèque", 0, 0) }),
    ]);
    expect(plan.cartons[0]!.items.map((i) => i.id)).toEqual(["b", "a", "c"]);
  });

  it("emballe seul un objet fragile, laisse voyager tel quel un objet trop grand", () => {
    const plan = movingPlan([
      item("pendule", { kind: "object", widthMm: 280, heightCm: 40, depthCm: 14, fragile: true }),
      item("affiche", { kind: "object", widthMm: 700, heightCm: 100, depthCm: 3 }),
      item("livre"),
    ]);
    expect(plan.cartons.filter((c) => c.fragile).map((c) => c.items.map((i) => i.id))).toEqual([["pendule"]]);
    expect(plan.loose.map((l) => l.id)).toEqual(["affiche"]);
    expect(plan.totals).toMatchObject({ fragile: 1, objects: 2, books: 1 });
  });

  it("liste ce qui n'a pas de place prévue, et les meubles qui déménagent", () => {
    const plan = movingPlan(
      [item("sans", { to: null }), item("nulle-part", { from: null, to: null })],
      [{ objectId: "o", name: "Commode", from: "Commode du salon — Salon", to: null }],
    );
    expect(plan.noDestination.map((n) => n.id)).toEqual(["sans"]);
    expect(plan.cartons).toEqual([]);
    expect(plan.furniture[0]).toMatchObject({ name: "Commode", to: null });
  });

  it("un livre sans place chez moi part « d'ailleurs »", () => {
    const plan = movingPlan([item("l", { from: null })]);
    expect(plan.cartons[0]!.from).toBe("Ailleurs chez moi");
  });
});
