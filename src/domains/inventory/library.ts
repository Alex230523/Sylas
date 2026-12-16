import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { getShelf, listShelves, type Shelf } from "../homestead/furniture";
import { FURNITURE_STYLES, SITE_IDS, type FurnitureStyle, type Site } from "../homestead/plan-format";
import {
  bookDimensions,
  objectFootprint,
  proposeShelving,
  reorder,
  shelfFill,
  shelfName,
  type Binding,
  type BookGenre,
  type ShelvingProposal,
} from "./library-format";
import { furnitureLabel, movingPlan, type MovingFurniture, type MovingItem, type MovingPlace, type MovingPlan } from "./moving-format";
import { addBookByIsbn, type BookSource, type ScanResult } from "./scan";

/**
 * Bibliothèque en 3D (lot 12, ADR 0039) : où est chaque livre, dans chaque
 * maison — meuble, étagère, rang. Un livre a au plus une place par maison :
 * aujourd'hui (« Chez moi ») et prévue (Homestead).
 *
 * Ne sont rangés que les livres qu'Alex possède sur papier (ni envies, ni
 * numériques, ni audio).
 */

/**
 * Ce qui se pose sur une étagère : un livre, ou (lot 12B, ADR 0040) un objet
 * de l'inventaire — une pendule, un vase, une boîte. Pour un objet,
 * `thicknessMm` est sa largeur sur l'étagère.
 */
export type ShelfItem = {
  id: string;
  kind: "book" | "object";
  title: string;
  authors: string[];
  genre: BookGenre | null;
  binding: Binding | null;
  heightCm: number;
  thicknessMm: number;
  /** Profondeur d'un objet (cm), quand elle est connue. */
  depthCm: number | null;
  estimated: boolean;
  spineColor: string | null;
  /** Couverture d'un livre, photo d'un objet. */
  hasCover: boolean;
  status: string | null;
  /** « Antiquité › Horlogerie » pour un objet. */
  category: string | null;
  fragile: boolean;
};
/** Nom d'avant le lot 12B, gardé pour les appelants qui ne rangent que des livres. */
export type ShelfBook = ShelfItem;

type BookRow = {
  item_id: string;
  title: string;
  authors: string[];
  genre: BookGenre | null;
  binding: Binding;
  pages: number | null;
  height_cm: string | null;
  thickness_mm: string | null;
  spine_color: string | null;
  has_cover: boolean;
  status: string;
};

const BOOK_FIELDS = `b.item_id, i.title, b.authors, b.genre, b.binding, b.pages, b.height_cm::text, b.thickness_mm::text, b.spine_color,
  (b.cover IS NOT NULL) AS has_cover, b.status`;

/** Les livres qui se rangent : sur papier, possédés, pas retirés. */
const SHELVABLE = `i.archived_at IS NULL AND b.format = 'paper' AND b.status <> 'wishlist'`;

function toShelfBook(r: BookRow): ShelfItem {
  const dims = bookDimensions({
    binding: r.binding,
    pages: r.pages,
    heightCm: r.height_cm === null ? null : Number(r.height_cm),
    thicknessMm: r.thickness_mm === null ? null : Number(r.thickness_mm),
  });
  return {
    id: r.item_id,
    kind: "book",
    title: r.title,
    authors: r.authors,
    genre: r.genre,
    binding: r.binding,
    heightCm: dims.heightCm,
    thicknessMm: dims.thicknessMm,
    depthCm: null,
    estimated: dims.estimated,
    spineColor: r.spine_color,
    hasCover: r.has_cover,
    status: r.status,
    category: null,
    fragile: false,
  };
}

type ObjectRow = {
  item_id: string;
  title: string;
  width_cm: string | null;
  height_cm: string | null;
  depth_cm: string | null;
  has_photo: boolean;
  fragile: boolean;
  category_path: string | null;
};

const OBJECT_FIELDS = `o.item_id, i.title, o.width_cm::text, o.height_cm::text, o.depth_cm::text, (o.photo IS NOT NULL) AS has_photo, o.fragile,
  (SELECT coalesce(pc.name || ' › ', '') || c.name FROM object_categories c LEFT JOIN object_categories pc ON pc.id = c.parent_id
    WHERE c.id = o.category_id) AS category_path`;

/** Les objets qui se rangent : pas retirés, et qui ne sont pas eux-mêmes un meuble du plan. */
const OBJECT_SHELVABLE = `i.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM homestead_parts hp WHERE hp.object_id = o.item_id)`;

const num = (v: string | null) => (v === null ? null : Number(v));

function toShelfObject(r: ObjectRow): ShelfItem {
  const foot = objectFootprint({ widthCm: num(r.width_cm), heightCm: num(r.height_cm) });
  return {
    id: r.item_id,
    kind: "object",
    title: r.title,
    authors: [],
    genre: null,
    binding: null,
    heightCm: foot.heightCm,
    thicknessMm: foot.widthMm,
    depthCm: num(r.depth_cm),
    estimated: foot.estimated,
    spineColor: null,
    hasCover: r.has_photo,
    status: null,
    category: r.category_path,
    fragile: r.fragile,
  };
}

// ── Lecture ──────────────────────────────────────────────────────────────

export type FurnitureSummary = {
  id: string;
  name: string;
  /** Lot 12B : sa forme, et l'objet de l'inventaire qu'il est. */
  style: FurnitureStyle;
  objectId: string | null;
  roomId: string | null;
  roomName: string | null;
  w: number;
  d: number;
  h: number;
  columns: number;
  rows: number;
  books: number;
  /** Lot 12B : objets posés dans ce meuble. */
  objects: number;
  usedMm: number;
  capacityMm: number;
};

export type ShelfView = Shelf & {
  /** Livres et objets, de gauche à droite. */
  books: ShelfItem[];
  fill: ReturnType<typeof shelfFill>;
};

export type LibraryView = {
  site: Site;
  furniture: FurnitureSummary[];
  /** Livres rangés dans cette maison. */
  placed: number;
  /** Livres sur papier sans place dans cette maison (ou dans un meuble retiré). */
  unplaced: ShelfItem[];
  /** Lot 12B : objets rangés dans cette maison, et objets sans place. */
  placedObjects: number;
  unplacedObjects: ShelfItem[];
};

type FurnitureRow = {
  id: string;
  name: string;
  room_id: string | null;
  room_name: string | null;
  w: string;
  d: string;
  h: string;
  furniture_style: FurnitureStyle | null;
  object_id: string | null;
};

async function furnitureRows(db: Queryable, site: Site, partIds?: string[]): Promise<FurnitureRow[]> {
  return (
    await db.query<FurnitureRow>(
      `SELECT f.id, f.name, r.id AS room_id, r.name AS room_name, f.w::text, f.d::text, f.h::text, f.furniture_style, f.object_id
         FROM homestead_parts f LEFT JOIN homestead_parts r ON r.id = f.parent_id
        WHERE f.kind = 'furniture' AND f.site = $1 AND f.archived_at IS NULL AND ($2::uuid[] IS NULL OR f.id = ANY($2::uuid[]))
        ORDER BY r.name NULLS LAST, f.name, f.id`,
      [site, partIds ?? null],
    )
  ).rows;
}

/** Les livres et objets rangés sur ces étagères, par étagère, de gauche à droite. */
async function itemsOnShelves(db: Queryable, site: Site, shelfIds: string[]): Promise<Map<string, ShelfItem[]>> {
  const map = new Map<string, ShelfItem[]>();
  if (!shelfIds.length) return map;
  type Placed = { shelf_id: string; position: number; placed_at: Date };
  const books = (
    await db.query<BookRow & Placed>(
      `SELECT p.shelf_id, p.position, p.placed_at, ${BOOK_FIELDS}
         FROM placements p JOIN books b ON b.item_id = p.item_id JOIN items i ON i.id = b.item_id
        WHERE p.site = $1 AND p.shelf_id = ANY($2::uuid[]) AND i.archived_at IS NULL`,
      [site, shelfIds],
    )
  ).rows.map((r) => ({ ...r, item: toShelfBook(r) }));
  const objects = (
    await db.query<ObjectRow & Placed>(
      `SELECT p.shelf_id, p.position, p.placed_at, ${OBJECT_FIELDS}
         FROM placements p JOIN inventory_objects o ON o.item_id = p.item_id JOIN items i ON i.id = o.item_id
        WHERE p.site = $1 AND p.shelf_id = ANY($2::uuid[]) AND i.archived_at IS NULL`,
      [site, shelfIds],
    )
  ).rows.map((r) => ({ ...r, item: toShelfObject(r) }));
  const all = [...books, ...objects].sort(
    (a, b) =>
      a.shelf_id.localeCompare(b.shelf_id) ||
      a.position - b.position ||
      a.placed_at.getTime() - b.placed_at.getTime() ||
      a.item.id.localeCompare(b.item.id),
  );
  for (const r of all) map.set(r.shelf_id, [...(map.get(r.shelf_id) ?? []), r.item]);
  return map;
}

/** Vue d'ensemble d'une maison : ses meubles et leur remplissage, et les livres à ranger. */
export async function libraryView(db: Queryable, site: Site): Promise<LibraryView> {
  const furniture = await furnitureRows(db, site);
  const shelves = await listShelves(db, { site });
  const books = await itemsOnShelves(
    db,
    site,
    shelves.map((s) => s.id),
  );
  const summaries = furniture.map((f): FurnitureSummary => {
    const own = shelves.filter((s) => s.partId === f.id);
    let used = 0;
    let capacity = 0;
    let count = 0;
    let objects = 0;
    for (const s of own) {
      const list = books.get(s.id) ?? [];
      const fill = shelfFill(s, list);
      used += fill.usedMm;
      capacity += fill.capacityMm;
      count += list.filter((b) => b.kind === "book").length;
      objects += list.filter((b) => b.kind === "object").length;
    }
    return {
      id: f.id,
      name: f.name,
      style: f.furniture_style ?? "bookcase",
      objectId: f.object_id,
      roomId: f.room_id,
      roomName: f.room_name,
      w: Number(f.w),
      d: Number(f.d),
      h: Number(f.h),
      columns: own.length ? Math.max(...own.map((s) => s.col)) + 1 : 0,
      rows: own.length ? Math.max(...own.map((s) => s.row)) + 1 : 0,
      books: count,
      objects,
      usedMm: used,
      capacityMm: capacity,
    };
  });
  const unplaced = (
    await db.query<BookRow>(
      `SELECT ${BOOK_FIELDS} FROM books b JOIN items i ON i.id = b.item_id
        WHERE ${SHELVABLE}
          AND NOT EXISTS (
            SELECT 1 FROM placements p JOIN furniture_shelves s ON s.id = p.shelf_id JOIN homestead_parts f ON f.id = s.part_id
             WHERE p.item_id = b.item_id AND p.site = $1 AND f.archived_at IS NULL)
        ORDER BY i.title LIMIT 2000`,
      [site],
    )
  ).rows.map(toShelfBook);
  const unplacedObjects = (
    await db.query<ObjectRow>(
      `SELECT ${OBJECT_FIELDS} FROM inventory_objects o JOIN items i ON i.id = o.item_id
        WHERE ${OBJECT_SHELVABLE}
          AND NOT EXISTS (
            SELECT 1 FROM placements p JOIN furniture_shelves s ON s.id = p.shelf_id JOIN homestead_parts f ON f.id = s.part_id
             WHERE p.item_id = o.item_id AND p.site = $1 AND f.archived_at IS NULL)
        ORDER BY i.title LIMIT 2000`,
      [site],
    )
  ).rows.map(toShelfObject);
  return {
    site,
    furniture: summaries,
    placed: summaries.reduce((n, f) => n + f.books, 0),
    unplaced,
    placedObjects: summaries.reduce((n, f) => n + f.objects, 0),
    unplacedObjects,
  };
}

export type FurnitureView = {
  site: Site;
  furniture: FurnitureSummary;
  shelves: ShelfView[];
  /** Les autres meubles de la maison, pour déplacer un livre ailleurs. */
  others: { id: string; name: string; roomName: string | null; shelves: { id: string; label: string }[] }[];
};

/** Un meuble et ses étagères, avec leurs livres (la vue 3D d'un meuble). */
export async function furnitureView(db: Queryable, partId: string): Promise<FurnitureView | null> {
  if (!z.uuid().safeParse(partId).success) return null;
  const site = (
    await db.query<{ site: Site }>(`SELECT site FROM homestead_parts WHERE id = $1 AND kind = 'furniture' AND archived_at IS NULL`, [
      partId,
    ])
  ).rows[0]?.site;
  if (!site) return null;
  const view = await libraryView(db, site);
  const summary = view.furniture.find((f) => f.id === partId);
  if (!summary) return null;
  const all = await listShelves(db, { site });
  const shelves = all.filter((s) => s.partId === partId);
  const books = await itemsOnShelves(
    db,
    site,
    shelves.map((s) => s.id),
  );
  return {
    site,
    furniture: summary,
    shelves: shelves.map((s) => {
      const list = books.get(s.id) ?? [];
      return { ...s, books: list, fill: shelfFill(s, list) };
    }),
    others: view.furniture.map((f) => ({
      id: f.id,
      name: f.name,
      roomName: f.roomName,
      shelves: all
        .filter((s) => s.partId === f.id)
        .map((s) => ({ id: s.id, label: shelfName(s, f.columns, FURNITURE_STYLES[f.style].surface) })),
    })),
  };
}

/** Ce que montre le devant d'une étagère sur le plan : un trait par livre, un bloc par objet (`ratio` : sa hauteur sur celle de l'étagère). */
export type FrontSpine = { color: string | null; mm: number; object?: boolean; ratio?: number };
export type FurnitureFronts = Record<string, { col: number; row: number; spines: FrontSpine[] }[]>;

/** Pour le plan 3D : la couleur des dos de chaque étagère, de gauche à droite (le devant des meubles). */
export async function furnitureFronts(db: Queryable, site: Site): Promise<FurnitureFronts> {
  const shelves = await listShelves(db, { site });
  const books = await itemsOnShelves(
    db,
    site,
    shelves.map((s) => s.id),
  );
  const out: FurnitureFronts = {};
  for (const s of shelves) {
    (out[s.partId] ??= []).push({
      col: s.col,
      row: s.row,
      spines: (books.get(s.id) ?? []).map((b) =>
        b.kind === "object"
          ? { color: null, mm: b.thicknessMm, object: true, ratio: Math.min(1, b.heightCm / Math.max(1, s.heightCm)) }
          : { color: b.spineColor, mm: b.thicknessMm },
      ),
    });
  }
  return out;
}

/** Où est un livre (ou un objet), dans chaque maison. `shelf` : « Colonne 2, étagère 3 », « Dessus ». */
export async function placesOf(
  db: Queryable,
  itemId: string,
): Promise<
  {
    site: Site;
    furnitureId: string;
    furnitureName: string;
    roomName: string | null;
    col: number;
    row: number;
    columns: number;
    position: number;
    shelf: string;
  }[]
> {
  const rows = (
    await db.query<{
      site: Site;
      furnitureId: string;
      furnitureName: string;
      roomName: string | null;
      col: number;
      row: number;
      columns: number;
      position: number;
      style: FurnitureStyle | null;
    }>(
      `SELECT p.site, f.id AS "furnitureId", f.name AS "furnitureName", r.name AS "roomName", s.col, s.row, p.position,
              f.furniture_style AS style, (SELECT max(x.col) + 1 FROM furniture_shelves x WHERE x.part_id = f.id)::int AS columns
         FROM placements p JOIN furniture_shelves s ON s.id = p.shelf_id JOIN homestead_parts f ON f.id = s.part_id
         LEFT JOIN homestead_parts r ON r.id = f.parent_id
        WHERE p.item_id = $1 AND f.archived_at IS NULL
        ORDER BY p.site DESC`,
      [itemId],
    )
  ).rows;
  return rows.map(({ style, ...r }) => ({ ...r, shelf: shelfName(r, r.columns, FURNITURE_STYLES[style ?? "bookcase"].surface) }));
}

// ── Ranger ───────────────────────────────────────────────────────────────

export const placeSchema = z.object({
  itemId: z.uuid(),
  shelfId: z.uuid(),
  /** Rang voulu (0 = tout à gauche) ; absent : au bout de l'étagère. */
  position: z.number().int().min(0).max(9999).nullish(),
});

async function shelfOrder(db: Queryable, shelfId: string, site: Site): Promise<string[]> {
  return (
    await db.query<{ item_id: string }>(
      `SELECT item_id FROM placements WHERE shelf_id = $1 AND site = $2 ORDER BY position, placed_at FOR UPDATE`,
      [shelfId, site],
    )
  ).rows.map((r) => r.item_id);
}

async function writeOrder(db: Queryable, shelfId: string, site: Site, ids: string[]): Promise<void> {
  for (const [position, itemId] of ids.entries()) {
    await db.query(`UPDATE placements SET position = $4 WHERE item_id = $1 AND site = $2 AND shelf_id = $3`, [
      itemId,
      site,
      shelfId,
      position,
    ]);
  }
}

async function assertShelvable(db: Queryable, itemId: string): Promise<string> {
  const row = (
    await db.query<{ title: string; format: string; status: string }>(
      `SELECT i.title, b.format, b.status FROM books b JOIN items i ON i.id = b.item_id WHERE b.item_id = $1 AND i.archived_at IS NULL`,
      [itemId],
    )
  ).rows[0];
  if (row) {
    if (row.format !== "paper") throw new AppError("INVALID_INPUT", "seul un livre papier se range sur une étagère");
    if (row.status === "wishlist") throw new AppError("INVALID_INPUT", "une envie n'est pas encore à toi : rien à ranger");
    return row.title;
  }
  // Lot 12B : un objet de l'inventaire se range comme un livre, sauf s'il est lui-même un meuble du plan.
  const object = (
    await db.query<{ title: string; furniture: boolean }>(
      `SELECT i.title, EXISTS (SELECT 1 FROM homestead_parts hp WHERE hp.object_id = o.item_id) AS furniture
         FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE o.item_id = $1 AND i.archived_at IS NULL`,
      [itemId],
    )
  ).rows[0];
  if (!object) throw new AppError("NOT_FOUND", "livre ou objet introuvable");
  if (object.furniture) throw new AppError("INVALID_INPUT", "cet objet est un meuble du plan : il ne se pose pas sur une étagère");
  return object.title;
}

/**
 * Pose un livre (ou un objet) sur une étagère, au rang voulu (ou au bout). S'il était déjà
 * rangé dans cette maison, il quitte sa place : ses anciens voisins se
 * resserrent. Rend son rang final.
 */
export async function placeItem(
  db: Queryable,
  input: z.input<typeof placeSchema>,
  actor: Actor,
  action: "placed" | "scanned" = "placed",
): Promise<number> {
  const data = placeSchema.parse(input);
  return withTransaction(db, async (client) => {
    const shelf = await getShelf(client, data.shelfId);
    if (!shelf) throw new AppError("NOT_FOUND", "étagère introuvable");
    await assertShelvable(client, data.itemId);
    const site = shelf.site;
    // Un verrou par maison : deux gestes en même temps ne se marchent pas sur les rangs.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('placements:' || $1))`, [site]);
    const before = (
      await client.query<{ shelf_id: string }>(`SELECT shelf_id FROM placements WHERE item_id = $1 AND site = $2`, [data.itemId, site])
    ).rows[0];
    if (before && before.shelf_id !== shelf.id) {
      await client.query(`DELETE FROM placements WHERE item_id = $1 AND site = $2`, [data.itemId, site]);
      await writeOrder(client, before.shelf_id, site, await shelfOrder(client, before.shelf_id, site));
    }
    const current = await shelfOrder(client, shelf.id, site);
    const ids = reorder(current, data.itemId, data.position ?? null);
    if (!current.includes(data.itemId)) {
      await client.query(`INSERT INTO placements (item_id, site, shelf_id, position) VALUES ($1, $2, $3, $4)`, [
        data.itemId,
        site,
        shelf.id,
        ids.indexOf(data.itemId),
      ]);
    }
    await writeOrder(client, shelf.id, site, ids);
    await emitEvent(client, {
      type: "inventory.placement_changed",
      actor,
      itemId: data.itemId,
      payload: { action: before ? (action === "scanned" ? "scanned" : "moved") : action, site, count: 1 },
    });
    return ids.indexOf(data.itemId);
  });
}

export const unplaceSchema = z.object({ itemId: z.uuid(), site: z.enum(SITE_IDS) });

/** Retire un livre ou un objet de son étagère (il redevient « à ranger » dans cette maison). */
export async function unplaceItem(db: Queryable, input: z.input<typeof unplaceSchema>, actor: Actor): Promise<void> {
  const data = unplaceSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('placements:' || $1))`, [data.site]);
    const before = (
      await client.query<{ shelf_id: string }>(`DELETE FROM placements WHERE item_id = $1 AND site = $2 RETURNING shelf_id`, [
        data.itemId,
        data.site,
      ])
    ).rows[0];
    if (!before) throw new AppError("NOT_FOUND", "rien de rangé à ce nom dans cette maison");
    await writeOrder(client, before.shelf_id, data.site, await shelfOrder(client, before.shelf_id, data.site));
    await emitEvent(client, {
      type: "inventory.placement_changed",
      actor,
      itemId: data.itemId,
      payload: { action: "removed", site: data.site, count: 1 },
    });
  });
}

export const scanShelfSchema = z.object({
  shelfId: z.uuid(),
  isbn: z.string().trim().min(10).max(20),
  /** Réponse à « c'est ce livre-ci ? » : un nouveau livre, ou la fiche sans ISBN à compléter. */
  newBook: z.boolean().optional(),
  attachTo: z.uuid().optional(),
});

export type ScanShelfResult =
  | { found: true; id: string; title: string; created: boolean; position: number; overflowMm: number; tooTall: boolean }
  | Extract<ScanResult, { found: false }>;

/**
 * « Je range cette étagère » : Alex scanne les livres de gauche à droite ;
 * chacun se pose au bout de l'étagère (et quitte son ancienne place dans
 * cette maison). Un livre inconnu est d'abord ajouté depuis Open Library.
 */
export async function scanToShelf(
  db: Queryable,
  source: BookSource | null,
  input: z.input<typeof scanShelfSchema>,
  actor: Actor,
): Promise<ScanShelfResult> {
  const data = scanShelfSchema.parse(input);
  const shelf = await getShelf(db, data.shelfId);
  if (!shelf) throw new AppError("NOT_FOUND", "étagère introuvable");
  const scan = await addBookByIsbn(
    db,
    source,
    data.isbn,
    { status: "to_read", format: "paper", newBook: data.newBook, attachTo: data.attachTo },
    actor,
  );
  if (!scan.found) return scan;
  const position = await placeItem(db, { itemId: scan.id, shelfId: shelf.id, position: null }, actor, "scanned");
  const list = (await itemsOnShelves(db, shelf.site, [shelf.id])).get(shelf.id) ?? [];
  const fill = shelfFill(shelf, list);
  const book = list.find((b) => b.id === scan.id);
  return {
    found: true,
    id: scan.id,
    title: scan.title,
    created: scan.created,
    position,
    overflowMm: fill.overflowMm,
    tooTall: book ? book.heightCm > shelf.heightCm : false,
  };
}

// ── Proposition de rangement ─────────────────────────────────────────────

export const shelvingSchema = z.object({ site: z.enum(SITE_IDS), keepPlaced: z.boolean().default(true) });

/** Ce que SYLAS propose (rien n'est écrit) : Alex regarde, puis applique. */
export async function shelvingProposal(
  db: Queryable,
  input: z.input<typeof shelvingSchema>,
): Promise<ShelvingProposal & { shelves: Shelf[]; books: Map<string, ShelfItem> }> {
  const data = shelvingSchema.parse(input);
  // Le pré-tri ne range des livres que dans les bibliothèques (pas sur un lit ni dans une commode).
  const furniture = (await furnitureRows(db, data.site)).filter((f) => (f.furniture_style ?? "bookcase") === "bookcase");
  const order = new Map(furniture.map((f, i) => [f.id, i]));
  const shelves = (await listShelves(db, { site: data.site })).filter((s) => order.has(s.partId));
  const all = (
    await db.query<BookRow & { shelf_id: string | null }>(
      `SELECT ${BOOK_FIELDS},
              (SELECT p.shelf_id FROM placements p JOIN furniture_shelves s ON s.id = p.shelf_id JOIN homestead_parts f ON f.id = s.part_id
                WHERE p.item_id = b.item_id AND p.site = $1 AND f.archived_at IS NULL) AS shelf_id
         FROM books b JOIN items i ON i.id = b.item_id
        WHERE ${SHELVABLE}`,
      [data.site],
    )
  ).rows;
  // Un livre posé ailleurs que dans une bibliothèque (sur une table, dans une commode) y reste, si Alex garde les places.
  const shelfIds = new Set(shelves.map((s) => s.id));
  const rows = (data.keepPlaced ? all.filter((r) => !r.shelf_id || shelfIds.has(r.shelf_id)) : all).map((r) =>
    r.shelf_id && !shelfIds.has(r.shelf_id) ? { ...r, shelf_id: null } : r,
  );
  const books = new Map(rows.map((r) => [r.item_id, toShelfBook(r)]));
  // Les objets posés restent où Alex les a mis : le pré-tri compte leur place.
  const fixed = [
    ...(
      await itemsOnShelves(
        db,
        data.site,
        shelves.map((s) => s.id),
      )
    ).entries(),
  ].flatMap(([shelfId, list]) => list.filter((i) => i.kind === "object").map((i) => ({ shelfId, widthMm: i.thicknessMm })));
  const proposal = proposeShelving(
    shelves.map((s) => ({ ...s, furnitureOrder: order.get(s.partId)! })),
    rows.map((r) => {
      const b = books.get(r.item_id)!;
      return {
        id: b.id,
        title: b.title,
        authors: b.authors,
        genre: b.genre,
        thicknessMm: b.thicknessMm,
        heightCm: b.heightCm,
        shelfId: r.shelf_id,
      };
    }),
    { keepPlaced: data.keepPlaced, fixed },
  );
  return { ...proposal, shelves, books };
}

/**
 * Applique la proposition (recalculée au moment d'appliquer, sur les mêmes
 * règles) : les étagères reçoivent leur genre, les livres leur place.
 * Sans `keepPlaced`, tous les livres de la maison sont d'abord retirés (les
 * objets, jamais).
 */
export async function applyShelving(
  db: Queryable,
  input: z.input<typeof shelvingSchema>,
  actor: Actor,
): Promise<{ placed: number; unplaced: number; labels: number }> {
  const data = shelvingSchema.parse(input);
  return withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('placements:' || $1))`, [data.site]);
    const proposal = await shelvingProposal(client, data);
    for (const label of proposal.labels)
      await client.query(`UPDATE furniture_shelves SET genre = $2 WHERE id = $1`, [label.shelfId, label.genre]);
    if (!data.keepPlaced) {
      // Seuls les livres sont retirés ; les objets gardent leur place, resserrée à gauche.
      const touched = (
        await client.query<{ shelf_id: string }>(
          `DELETE FROM placements p USING books b WHERE p.item_id = b.item_id AND p.site = $1 RETURNING p.shelf_id`,
          [data.site],
        )
      ).rows.map((r) => r.shelf_id);
      for (const shelfId of new Set(touched)) await writeOrder(client, shelfId, data.site, await shelfOrder(client, shelfId, data.site));
    }
    for (const p of proposal.placements) {
      await client.query(
        `INSERT INTO placements (item_id, site, shelf_id, position) VALUES ($1, $2, $3, $4)
         ON CONFLICT (item_id, site) DO UPDATE SET shelf_id = EXCLUDED.shelf_id, position = EXCLUDED.position, placed_at = now()`,
        [p.bookId, data.site, p.shelfId, p.position],
      );
    }
    await emitEvent(client, {
      type: "inventory.placement_changed",
      actor,
      payload: { action: "applied", site: data.site, count: proposal.placements.length },
    });
    return { placed: proposal.placements.length, unplaced: proposal.unplaced.length, labels: proposal.labels.length };
  });
}

// ── Couleur des dos ──────────────────────────────────────────────────────

export const spineColorsSchema = z
  .array(z.object({ id: z.uuid(), color: z.string().regex(/^#[0-9a-f]{6}$/) }))
  .min(1)
  .max(500);

/**
 * Couleurs des dos calculées par le navigateur à partir des couvertures (le
 * serveur ne décode pas d'images). N'écrit que les livres qui n'en avaient pas :
 * une couverture changée remet la couleur à vide.
 */
export async function saveSpineColors(db: Queryable, input: z.input<typeof spineColorsSchema>, actor: Actor): Promise<number> {
  const colors = spineColorsSchema.parse(input);
  return withTransaction(db, async (client) => {
    let saved = 0;
    for (const c of colors) {
      const r = await client.query(`UPDATE books SET spine_color = $2 WHERE item_id = $1 AND spine_color IS NULL AND cover IS NOT NULL`, [
        c.id,
        c.color,
      ]);
      if (!r.rowCount) continue;
      saved += 1;
      await emitEvent(client, { type: "item.updated", actor, itemId: c.id, payload: { fields: ["spine_color"] } });
    }
    return saved;
  });
}

/** Toutes les étagères d'une maison, nommées pour un menu (« Bibliothèque du salon — Colonne 2, étagère 3 »). */
export async function shelfTargets(db: Queryable, site: Site): Promise<{ id: string; label: string }[]> {
  const furniture = await furnitureRows(db, site);
  const shelves = await listShelves(db, { site });
  return furniture.flatMap((f) => {
    const own = shelves.filter((s) => s.partId === f.id);
    const columns = own.length ? Math.max(...own.map((s) => s.col)) + 1 : 1;
    const surface = FURNITURE_STYLES[f.furniture_style ?? "bookcase"].surface;
    return own.map((s) => ({ id: s.id, label: `${f.name}${f.room_name ? ` (${f.room_name})` : ""} — ${shelfName(s, columns, surface)}` }));
  });
}

// ── Déménagement (lot 12B) ───────────────────────────────────────────────

/**
 * Le plan de déménagement : tout ce qui a une place chez moi et/ou au
 * Homestead, mis en cartons par `movingPlan`. Rien n'est écrit.
 */
export async function movingPlanView(db: Queryable): Promise<MovingPlan> {
  const places = (
    await db.query<{
      item_id: string;
      site: Site;
      position: number;
      col: number;
      row: number;
      furniture_id: string;
      furniture_name: string;
      room_name: string | null;
      furniture_style: FurnitureStyle | null;
      columns: number;
    }>(
      `SELECT p.item_id, p.site, p.position, s.col, s.row, f.id AS furniture_id, f.name AS furniture_name, r.name AS room_name,
              f.furniture_style, (SELECT max(x.col) + 1 FROM furniture_shelves x WHERE x.part_id = f.id)::int AS columns
         FROM placements p JOIN furniture_shelves s ON s.id = p.shelf_id JOIN homestead_parts f ON f.id = s.part_id
         LEFT JOIN homestead_parts r ON r.id = f.parent_id
        WHERE f.archived_at IS NULL`,
    )
  ).rows;
  const ids = [...new Set(places.map((p) => p.item_id))];
  const items = new Map<string, ShelfItem>();
  if (ids.length) {
    for (const r of (
      await db.query<BookRow>(
        `SELECT ${BOOK_FIELDS} FROM books b JOIN items i ON i.id = b.item_id WHERE ${SHELVABLE} AND b.item_id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows)
      items.set(r.item_id, toShelfBook(r));
    for (const r of (
      await db.query<ObjectRow>(
        `SELECT ${OBJECT_FIELDS} FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE ${OBJECT_SHELVABLE} AND o.item_id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows)
      items.set(r.item_id, toShelfObject(r));
  }
  const placeOf = (r: (typeof places)[number]): MovingPlace => ({
    furnitureId: r.furniture_id,
    furnitureName: r.furniture_name,
    roomName: r.room_name,
    shelfLabel: shelfName(r, r.columns, FURNITURE_STYLES[r.furniture_style ?? "bookcase"].surface),
    col: r.col,
    row: r.row,
    position: r.position,
  });
  const movingItems: MovingItem[] = [...items.values()].map((item) => {
    const home = places.find((p) => p.item_id === item.id && p.site === "home");
    const there = places.find((p) => p.item_id === item.id && p.site === "homestead");
    return {
      id: item.id,
      kind: item.kind,
      title: item.title,
      widthMm: item.thicknessMm,
      heightCm: item.heightCm,
      depthCm: item.depthCm,
      fragile: item.fragile,
      from: home ? placeOf(home) : null,
      to: there ? placeOf(there) : null,
    };
  });
  const linked = (
    await db.query<{ object_id: string; title: string; site: Site; name: string; room_name: string | null }>(
      `SELECT f.object_id, i.title, f.site, f.name, r.name AS room_name
         FROM homestead_parts f JOIN items i ON i.id = f.object_id LEFT JOIN homestead_parts r ON r.id = f.parent_id
        WHERE f.kind = 'furniture' AND f.object_id IS NOT NULL AND f.archived_at IS NULL AND i.archived_at IS NULL`,
    )
  ).rows;
  const furniture = new Map<string, MovingFurniture>();
  for (const l of linked) {
    const entry = furniture.get(l.object_id) ?? { objectId: l.object_id, name: l.title, from: null, to: null };
    const label = furnitureLabel({ furnitureName: l.name, roomName: l.room_name });
    if (l.site === "home") entry.from = label;
    else entry.to = label;
    furniture.set(l.object_id, entry);
  }
  return movingPlan(movingItems, [...furniture.values()]);
}

/** Les meubles du plan qui sont cet objet (lot 12B) : chez moi, au Homestead. */
export async function furnitureOfObject(
  db: Queryable,
  objectId: string,
): Promise<{ id: string; site: Site; name: string; roomName: string | null }[]> {
  return (
    await db.query<{ id: string; site: Site; name: string; roomName: string | null }>(
      `SELECT f.id, f.site, f.name, r.name AS "roomName" FROM homestead_parts f LEFT JOIN homestead_parts r ON r.id = f.parent_id
        WHERE f.object_id = $1 AND f.archived_at IS NULL ORDER BY f.site`,
      [objectId],
    )
  ).rows;
}

/** Les objets qu'un meuble du plan peut être : le mobilier et les antiquités d'abord, puis les autres. */
export async function furnitureObjectChoices(db: Queryable): Promise<{ id: string; name: string }[]> {
  return (
    await db.query<{ id: string; name: string }>(
      `SELECT o.item_id AS id, i.title AS name FROM inventory_objects o JOIN items i ON i.id = o.item_id
        WHERE i.archived_at IS NULL
        ORDER BY (o.category IN ('mobilier', 'antiquite')) DESC, lower(i.title) LIMIT 1000`,
    )
  ).rows;
}
