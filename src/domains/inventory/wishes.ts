import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { patchOf } from "../../lib/patch";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { localDate } from "../../lib/time";
import { personalContextId } from "./books";
import { OBJECT_CATEGORY_IDS, WISH_PRIORITY_IDS, type WishPriority } from "./format";
import { createObject } from "./objects";

/**
 * Wishlist (lot 8, ADR 0034). Une envie est un élément `wish` ; « Je l'ai »
 * la marque obtenue et, si c'est un objet, l'ajoute à l'inventaire avec son
 * prix (lien « Créé depuis » de l'objet vers l'envie).
 */
export type Wish = {
  id: string;
  name: string;
  notes: string | null;
  priceCents: number | null;
  url: string | null;
  priority: WishPriority;
  /** La première catégorie : celle que voient les proches. */
  category: string | null;
  categories: string[];
  obtainedOn: string | null;
  objectId: string | null;
  createdAt: Date;
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const wishInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  notes: text(5000),
  price: z.number().min(0).max(100_000_000).nullish(),
  url: z
    .url()
    .max(1000)
    .refine((u) => /^https?:\/\//i.test(u), "adresse web attendue")
    .nullish(),
  priority: z.enum(WISH_PRIORITY_IDS).default("medium"),
  category: text(100),
  /** Plusieurs catégories (30/12/2026). Donné, il l'emporte sur `category`, qui devient sa première. */
  categories: z.array(z.string().trim().min(1).max(100)).max(8).optional(),
});

/** Les catégories à écrire : sans doublon (casse ignorée), dans l'ordre donné. */
function categoriesOf(data: { category?: string | null; categories?: string[] }): string[] | undefined {
  if (data.categories !== undefined) {
    const seen = new Set<string>();
    return data.categories.filter((c) => !seen.has(c.toLowerCase()) && seen.add(c.toLowerCase()));
  }
  if (data.category !== undefined) return data.category ? [data.category] : [];
  return undefined;
}
export const wishPatchSchema = patchOf(wishInputSchema);

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  price_cents: string | null;
  url: string | null;
  priority: WishPriority;
  category: string | null;
  categories: string[];
  obtained_on: string | null;
  object_item_id: string | null;
  created_at: Date;
};

const SELECT = `SELECT w.item_id, i.title, i.summary, w.price_cents, w.url, w.priority, w.category, w.categories, w.obtained_on::text, w.object_item_id, i.created_at
  FROM wishes w JOIN items i ON i.id = w.item_id`;

function toWish(r: Row): Wish {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    priceCents: r.price_cents === null ? null : Number(r.price_cents),
    url: r.url,
    priority: r.priority,
    category: r.category,
    categories: r.categories,
    obtainedOn: r.obtained_on,
    objectId: r.object_item_id,
    createdAt: r.created_at,
  };
}

export async function listWishes(db: Queryable, options: { obtained?: boolean } = {}): Promise<Wish[]> {
  return (
    await db.query<Row>(
      `${SELECT} WHERE i.archived_at IS NULL AND ($1::boolean IS NULL OR (w.obtained_on IS NOT NULL) = $1)
        ORDER BY w.obtained_on DESC NULLS FIRST,
                 array_position(ARRAY['high', 'medium', 'work', 'goal', 'low', 'someday'], w.priority), i.created_at DESC`,
      [options.obtained ?? null],
    )
  ).rows.map(toWish);
}

export async function getWish(db: Queryable, id: string): Promise<Wish | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND w.item_id = $1`, [id])).rows[0];
  return row ? toWish(row) : null;
}

export async function createWish(
  db: Queryable,
  input: z.input<typeof wishInputSchema>,
  actor: Actor,
  externalId?: string,
): Promise<string> {
  const data = wishInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "wish",
        title: data.name,
        summary: data.notes,
        contextId: await personalContextId(client),
        source: externalId ? "notion" : "sylas",
        externalId: externalId ?? null,
      },
      actor,
    );
    const categories = categoriesOf(data) ?? [];
    await client.query(`INSERT INTO wishes (item_id, price_cents, url, priority, category, categories) VALUES ($1, $2, $3, $4, $5, $6)`, [
      item.id,
      data.price === null || data.price === undefined ? null : Math.round(data.price * 100),
      data.url ?? null,
      data.priority,
      categories[0] ?? null,
      categories,
    ]);
    await emitEvent(client, {
      type: "inventory.wish_saved",
      actor,
      itemId: item.id,
      payload: { action: "created", priority: data.priority },
    });
    return item.id;
  });
}

export async function updateWish(db: Queryable, id: string, patch: z.input<typeof wishPatchSchema>, actor: Actor): Promise<void> {
  const data = wishPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = (await client.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND w.item_id = $1 FOR UPDATE OF w`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "envie introuvable");
    const current = toWish(row);
    if (data.name !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.name ? { title: data.name } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const priority = data.priority ?? current.priority;
    const categories = categoriesOf(data) ?? current.categories;
    await client.query(`UPDATE wishes SET price_cents = $2, url = $3, priority = $4, category = $5, categories = $6 WHERE item_id = $1`, [
      id,
      data.price !== undefined ? (data.price === null ? null : Math.round(data.price * 100)) : current.priceCents,
      data.url !== undefined ? (data.url ?? null) : current.url,
      priority,
      categories[0] ?? null,
      categories,
    ]);
    await emitEvent(client, { type: "inventory.wish_saved", actor, itemId: id, payload: { action: "updated", priority } });
  });
}

export const obtainSchema = z.object({
  /** Ajouter l'objet à l'inventaire (non pour une expérience, un cours…). */
  toInventory: z.boolean().default(true),
  category: z.enum(OBJECT_CATEGORY_IDS).default("autre"),
  room: z.string().trim().max(100).nullish(),
});

/** « Je l'ai » : l'envie est obtenue ; l'objet est ajouté à l'inventaire avec le prix de l'envie. */
export async function obtainWish(
  db: Queryable,
  id: string,
  input: z.input<typeof obtainSchema>,
  actor: Actor,
  today = localDate(),
): Promise<{ objectId: string | null }> {
  const data = obtainSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = (await client.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND w.item_id = $1 FOR UPDATE OF w`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "envie introuvable");
    const wish = toWish(row);
    if (wish.obtainedOn) throw new AppError("CONFLICT", "cette envie est déjà marquée obtenue");
    let objectId: string | null = null;
    if (data.toInventory) {
      objectId = await createObject(
        client,
        {
          name: wish.name,
          notes: wish.notes,
          category: data.category,
          room: data.room ?? null,
          purchasedOn: today,
          price: wish.priceCents === null ? null : wish.priceCents / 100,
        },
        actor,
        { source: "wishlist" },
      );
      await linkItems(client, { fromItemId: objectId, toItemId: id, relation: "created_from" }, actor);
    }
    await client.query(`UPDATE wishes SET obtained_on = $2, object_item_id = $3 WHERE item_id = $1`, [id, today, objectId]);
    await emitEvent(client, { type: "inventory.wish_obtained", actor, itemId: id, payload: { toInventory: data.toInventory } });
    return { objectId };
  });
}

export async function removeWish(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query(
      `SELECT 1 FROM wishes w JOIN items i ON i.id = w.item_id WHERE w.item_id = $1 AND i.archived_at IS NULL`,
      [id],
    );
    if (!found.rowCount) throw new AppError("NOT_FOUND", "envie introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "inventory.wish_removed", target: id });
  });
}
