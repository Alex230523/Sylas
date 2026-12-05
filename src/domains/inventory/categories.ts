import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { OBJECT_CATEGORY_IDS, type ObjectCategory } from "./format";

/**
 * Catégories des objets (lot 12B, ADR 0040) : deux niveaux, modifiables par
 * Alex (« Antiquité › Horlogerie »). Les catégories d'origine du lot 8 gardent
 * leur code : un objet garde aussi, dans `category`, le code de sa catégorie
 * de premier niveau (filtres, événements, import) ; une catégorie créée par
 * Alex donne « autre ».
 */
export type ObjectCategoryNode = {
  id: string;
  name: string;
  code: string | null;
  parentId: string | null;
  /** Objets rangés dans cette catégorie (et, pour une catégorie, dans ses sous-catégories). */
  count: number;
  children: ObjectCategoryNode[];
};

type Row = { id: string; name: string; code: string | null; parent_id: string | null; position: number; count: number };

/** Toutes les catégories, en arbre, dans l'ordre choisi. */
export async function listCategories(db: Queryable): Promise<ObjectCategoryNode[]> {
  const rows = (
    await db.query<Row>(
      `SELECT c.id, c.name, c.code, c.parent_id, c.position,
              (SELECT count(*)::int FROM inventory_objects o JOIN items i ON i.id = o.item_id
                WHERE i.archived_at IS NULL AND o.category_id = c.id) AS count
         FROM object_categories c ORDER BY c.position, lower(c.name)`,
    )
  ).rows;
  const node = (r: Row): ObjectCategoryNode => ({
    id: r.id,
    name: r.name,
    code: r.code,
    parentId: r.parent_id,
    count: r.count,
    children: [],
  });
  const tops = rows.filter((r) => !r.parent_id).map(node);
  for (const r of rows.filter((x) => x.parent_id)) {
    const top = tops.find((t) => t.id === r.parent_id);
    if (top) top.children.push(node(r));
  }
  for (const t of tops) t.count += t.children.reduce((n, c) => n + c.count, 0);
  return tops;
}

/** « Antiquité › Horlogerie » pour chaque catégorie (les menus et les fiches). */
export function categoryPaths(tree: ObjectCategoryNode[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of tree) {
    map.set(t.id, t.name);
    for (const c of t.children) map.set(c.id, `${t.name} › ${c.name}`);
  }
  return map;
}

/**
 * La catégorie d'un objet : par son identifiant (choix d'Alex), sinon par un
 * code d'origine (import, wishlist). Rend l'identifiant et le code du premier niveau.
 */
export async function resolveCategory(
  db: Queryable,
  input: { categoryId?: string | null; category?: ObjectCategory | null },
): Promise<{ categoryId: string | null; code: ObjectCategory }> {
  if (input.categoryId) {
    const row = (
      await db.query<{ id: string; top_code: string | null }>(
        `SELECT c.id, coalesce(p.code, c.code) AS top_code FROM object_categories c LEFT JOIN object_categories p ON p.id = c.parent_id
          WHERE c.id = $1`,
        [input.categoryId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "catégorie introuvable");
    const code = (OBJECT_CATEGORY_IDS as readonly string[]).includes(row.top_code ?? "") ? (row.top_code as ObjectCategory) : "autre";
    return { categoryId: row.id, code };
  }
  const code = input.category ?? "autre";
  const id = (await db.query<{ id: string }>(`SELECT id FROM object_categories WHERE code = $1`, [code])).rows[0]?.id ?? null;
  return { categoryId: id, code };
}

const name = z.string().trim().min(1).max(60);
export const categoryInputSchema = z.object({ name, parentId: z.uuid().nullish() });
export const categoryPatchSchema = z
  .object({ name, position: z.number().int().min(0).max(10_000) })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

function duplicate(error: unknown): boolean {
  return (error as { code?: string }).code === "23505";
}

export async function createCategory(db: Queryable, input: z.input<typeof categoryInputSchema>, actor: Actor): Promise<string> {
  const data = categoryInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (data.parentId) {
      const parent = (
        await client.query<{ parent_id: string | null }>(`SELECT parent_id FROM object_categories WHERE id = $1`, [data.parentId])
      ).rows[0];
      if (!parent) throw new AppError("NOT_FOUND", "catégorie introuvable");
      if (parent.parent_id) throw new AppError("INVALID_INPUT", "deux niveaux au plus : choisis une catégorie de premier niveau");
    }
    const position = (
      await client.query<{ n: number }>(
        `SELECT coalesce(max(position), 0) + 1 AS n FROM object_categories WHERE parent_id IS NOT DISTINCT FROM $1`,
        [data.parentId ?? null],
      )
    ).rows[0]!.n;
    try {
      const id = (
        await client.query<{ id: string }>(`INSERT INTO object_categories (parent_id, name, position) VALUES ($1, $2, $3) RETURNING id`, [
          data.parentId ?? null,
          data.name,
          position,
        ])
      ).rows[0]!.id;
      await emitEvent(client, {
        type: "inventory.categories_changed",
        actor,
        payload: { action: "created", level: data.parentId ? 2 : 1 },
      });
      return id;
    } catch (error) {
      if (duplicate(error)) throw new AppError("CONFLICT", "cette catégorie existe déjà à cet endroit");
      throw error;
    }
  });
}

export async function updateCategory(db: Queryable, id: string, input: z.input<typeof categoryPatchSchema>, actor: Actor): Promise<void> {
  const data = categoryPatchSchema.parse(input);
  await withTransaction(db, async (client) => {
    try {
      const r = await client.query<{ parent_id: string | null }>(
        `UPDATE object_categories SET name = coalesce($2, name), position = coalesce($3, position) WHERE id = $1 RETURNING parent_id`,
        [id, data.name ?? null, data.position ?? null],
      );
      if (!r.rowCount) throw new AppError("NOT_FOUND", "catégorie introuvable");
      await emitEvent(client, {
        type: "inventory.categories_changed",
        actor,
        payload: { action: "updated", level: r.rows[0]!.parent_id ? 2 : 1 },
      });
    } catch (error) {
      if (duplicate(error)) throw new AppError("CONFLICT", "cette catégorie existe déjà à cet endroit");
      throw error;
    }
  });
}

/**
 * Retire une catégorie. Ses objets ne sont jamais perdus : ceux d'une
 * sous-catégorie remontent dans sa catégorie ; ceux d'une catégorie (et de ses
 * sous-catégories) vont dans « Autre ». « Autre » ne se retire pas.
 */
export async function removeCategory(db: Queryable, id: string, actor: Actor): Promise<{ moved: number }> {
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ parent_id: string | null; code: string | null }>(
        `SELECT parent_id, code FROM object_categories WHERE id = $1 FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "catégorie introuvable");
    if (row.code === "autre") throw new AppError("INVALID_INPUT", "« Autre » reçoit les objets sans catégorie : elle reste");
    const fallback =
      row.parent_id ?? (await client.query<{ id: string }>(`SELECT id FROM object_categories WHERE code = 'autre'`)).rows[0]!.id;
    const fallbackCode = row.parent_id
      ? ((await client.query<{ code: string | null }>(`SELECT code FROM object_categories WHERE id = $1`, [row.parent_id])).rows[0]?.code ??
        "autre")
      : "autre";
    const moved = await client.query(
      `UPDATE inventory_objects SET category_id = $2, category = $3
        WHERE category_id = $1 OR category_id IN (SELECT id FROM object_categories WHERE parent_id = $1)`,
      [id, fallback, (OBJECT_CATEGORY_IDS as readonly string[]).includes(fallbackCode) ? fallbackCode : "autre"],
    );
    await client.query(`DELETE FROM object_categories WHERE id = $1`, [id]);
    await emitEvent(client, { type: "inventory.categories_changed", actor, payload: { action: "removed", level: row.parent_id ? 2 : 1 } });
    return { moved: moved.rowCount ?? 0 };
  });
}

/** Pour un menu : un groupe par catégorie, ses sous-catégories dedans. */
export function categoryGroups(tree: ObjectCategoryNode[]): { id: string; label: string; children: { id: string; label: string }[] }[] {
  return tree.map((t) => ({ id: t.id, label: t.name, children: t.children.map((c) => ({ id: c.id, label: c.name })) }));
}
