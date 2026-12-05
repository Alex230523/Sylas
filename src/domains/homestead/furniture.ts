import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { BOOK_GENRE_IDS, shelfCells, surfaceCell, type BookGenre, type ShelfLayout } from "../inventory/library-format";
import { FURNITURE_STYLES, type FurnitureStyle, type Site } from "./plan-format";

/**
 * Étagères des meubles du plan 3D (lot 12, ADR 0039). Un meuble est une partie
 * (`furniture`) posée dans une pièce ; il est découpé en cases égales
 * (colonnes × étagères) qui gardent leurs vraies mesures en centimètres.
 * Redécouper un meuble garde les cases qui restent (et leurs livres) ; une case
 * qui disparaît rend ses livres « à ranger ».
 */
export type Shelf = {
  id: string;
  partId: string;
  col: number;
  row: number;
  widthCm: number;
  heightCm: number;
  depthCm: number;
  genre: BookGenre | null;
};

type ShelfRow = {
  id: string;
  part_id: string;
  col: number;
  row: number;
  width_cm: string;
  height_cm: string;
  depth_cm: string;
  genre: BookGenre | null;
};

const toShelf = (r: ShelfRow): Shelf => ({
  id: r.id,
  partId: r.part_id,
  col: r.col,
  row: r.row,
  widthCm: Number(r.width_cm),
  heightCm: Number(r.height_cm),
  depthCm: Number(r.depth_cm),
  genre: r.genre,
});

const SHELF_SELECT = `SELECT s.id, s.part_id, s.col, s.row, s.width_cm::text, s.height_cm::text, s.depth_cm::text, s.genre FROM furniture_shelves s`;

/** Les étagères des meubles en place d'une maison (ou de certains meubles), dans l'ordre de lecture. */
export async function listShelves(db: Queryable, filter: { site?: Site; partIds?: string[] }): Promise<Shelf[]> {
  return (
    await db.query<ShelfRow>(
      `${SHELF_SELECT} JOIN homestead_parts p ON p.id = s.part_id
        WHERE p.archived_at IS NULL AND ($1::text IS NULL OR p.site = $1) AND ($2::uuid[] IS NULL OR s.part_id = ANY($2::uuid[]))
        ORDER BY s.part_id, s.col, s.row`,
      [filter.site ?? null, filter.partIds ?? null],
    )
  ).rows.map(toShelf);
}

export async function getShelf(db: Queryable, id: string): Promise<(Shelf & { site: Site }) | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<ShelfRow & { site: Site }>(
      `SELECT s.id, s.part_id, s.col, s.row, s.width_cm::text, s.height_cm::text, s.depth_cm::text, s.genre, p.site
         FROM furniture_shelves s JOIN homestead_parts p ON p.id = s.part_id
        WHERE s.id = $1 AND p.archived_at IS NULL`,
      [id],
    )
  ).rows[0];
  return row ? { ...toShelf(row), site: row.site } : null;
}

/**
 * Découpe proposée d'un meuble : une colonne tous les 80 cm, une étagère tous
 * les 33 cm. Lot 12B : une commode a deux étagères intérieures ; une table, un
 * siège, un lit n'ont qu'un dessus.
 */
export function defaultLayout(dims: { w: number; h: number }, style: FurnitureStyle = "bookcase"): ShelfLayout {
  if (style === "cabinet") return { columns: Math.min(12, Math.max(1, Math.round(dims.w / 0.6))), rows: dims.h >= 1.4 ? 3 : 2 };
  if (FURNITURE_STYLES[style].surface) return { columns: 1, rows: 1 };
  return {
    columns: Math.min(12, Math.max(1, Math.round(dims.w / 0.8))),
    rows: Math.min(20, Math.max(1, Math.round(dims.h / 0.33))),
  };
}

export const layoutSchema = z.object({
  columns: z.number().int().min(1).max(12),
  rows: z.number().int().min(1).max(20),
});

/**
 * Écrit la découpe d'un meuble (dans la transaction de l'appelant). Les cases
 * qui restent gardent leur identifiant, leur genre et leurs livres ; leurs
 * mesures suivent celles du meuble. Rend le nombre de livres qui ont perdu
 * leur place. Le dessus d'une table garde la hauteur libre qu'Alex a réglée
 * (sauf `resetHeights`, quand le meuble change de forme).
 */
export async function writeLayout(
  db: Queryable,
  partId: string,
  dims: { w: number; d: number; h: number },
  layout: ShelfLayout,
  options: { resetHeights?: boolean } = {},
): Promise<{ released: number }> {
  const style = (
    await db.query<{ furniture_style: FurnitureStyle | null }>(`SELECT furniture_style FROM homestead_parts WHERE id = $1`, [partId])
  ).rows[0]?.furniture_style;
  const surface = style ? FURNITURE_STYLES[style].surface : false;
  // Une table, un siège, un lit n'ont que leur dessus : la découpe demandée ne s'applique pas.
  const cells = surface ? [surfaceCell(dims)] : shelfCells(dims, layout);
  if (!cells.length) throw new AppError("INVALID_INPUT", "trop d'étagères pour ce meuble (moins de 5 cm chacune)");
  const existing = (await db.query<ShelfRow>(`${SHELF_SELECT} WHERE s.part_id = $1 FOR UPDATE`, [partId])).rows;
  const keep = new Set(cells.map((c) => `${c.col}:${c.row}`));
  const gone = existing.filter((s) => !keep.has(`${s.col}:${s.row}`)).map((s) => s.id);
  let released = 0;
  if (gone.length) {
    released = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM placements WHERE shelf_id = ANY($1::uuid[])`, [gone]))
      .rows[0]!.n;
    await db.query(`DELETE FROM furniture_shelves WHERE id = ANY($1::uuid[])`, [gone]);
  }
  for (const c of cells) {
    await db.query(
      `INSERT INTO furniture_shelves (part_id, col, row, width_cm, height_cm, depth_cm) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (part_id, col, row) DO UPDATE SET width_cm = EXCLUDED.width_cm, depth_cm = EXCLUDED.depth_cm,
         height_cm = CASE WHEN $7::boolean THEN furniture_shelves.height_cm ELSE EXCLUDED.height_cm END`,
      [partId, c.col, c.row, c.widthCm, c.heightCm, c.depthCm, surface && !options.resetHeights],
    );
  }
  // Une étagère qui a disparu laisse un trou dans les rangs de personne : rien à renuméroter.
  return { released };
}

/** Découpe actuelle d'un meuble (colonnes et étagères). */
export async function currentLayout(db: Queryable, partId: string): Promise<ShelfLayout | null> {
  const r = (
    await db.query<{ columns: number | null; rows: number | null }>(
      `SELECT max(col) + 1 AS columns, max(row) + 1 AS rows FROM furniture_shelves WHERE part_id = $1`,
      [partId],
    )
  ).rows[0];
  return r?.columns && r.rows ? { columns: r.columns, rows: r.rows } : null;
}

async function lockFurniture(
  db: Queryable,
  partId: string,
): Promise<{ w: number; d: number; h: number; site: Site; style: FurnitureStyle | null }> {
  const row = (
    await db.query<{ w: string; d: string; h: string; site: Site; kind: string; furniture_style: FurnitureStyle | null }>(
      `SELECT w::text, d::text, h::text, site, kind, furniture_style FROM homestead_parts WHERE id = $1 AND archived_at IS NULL FOR UPDATE`,
      [partId],
    )
  ).rows[0];
  if (!row || row.kind !== "furniture") throw new AppError("NOT_FOUND", "meuble introuvable");
  return { w: Number(row.w), d: Number(row.d), h: Number(row.h), site: row.site, style: row.furniture_style };
}

/** Redécoupe un meuble (« 3 colonnes de 6 étagères »). */
export async function setShelfLayout(
  db: Queryable,
  partId: string,
  input: z.input<typeof layoutSchema>,
  actor: Actor,
): Promise<{ released: number }> {
  const layout = layoutSchema.parse(input);
  return withTransaction(db, async (client) => {
    const furniture = await lockFurniture(client, partId);
    if (furniture.style && FURNITURE_STYLES[furniture.style].surface)
      throw new AppError("INVALID_INPUT", "ce meuble n'a que son dessus : rien à découper");
    const result = await writeLayout(client, partId, furniture, layout);
    await emitEvent(client, { type: "inventory.shelves_changed", actor, payload: { action: "layout", site: furniture.site } });
    return result;
  });
}

export const shelfPatchSchema = z
  .object({
    genre: z.enum(BOOK_GENRE_IDS).nullable(),
    heightCm: z.number().min(5).max(300),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

/** Donne un genre à une étagère (pré-tri), ou change sa hauteur utile (une étagère plus haute pour les beaux livres). */
export async function updateShelf(db: Queryable, shelfId: string, input: z.input<typeof shelfPatchSchema>, actor: Actor): Promise<void> {
  const data = shelfPatchSchema.parse(input);
  await withTransaction(db, async (client) => {
    const shelf = await getShelf(client, shelfId);
    if (!shelf) throw new AppError("NOT_FOUND", "étagère introuvable");
    await client.query(
      `UPDATE furniture_shelves SET genre = CASE WHEN $2::boolean THEN $3 ELSE genre END, height_cm = coalesce($4, height_cm) WHERE id = $1`,
      [shelfId, data.genre !== undefined, data.genre ?? null, data.heightCm ?? null],
    );
    await emitEvent(client, {
      type: "inventory.shelves_changed",
      actor,
      payload: { action: data.genre !== undefined ? "labeled" : "resized", site: shelf.site },
    });
  });
}
