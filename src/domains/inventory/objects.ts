import { z } from "zod";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { patchOf } from "../../lib/patch";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { addDays, localDate } from "../../lib/time";
import { spendingBetween, transactionsByIds, type TransactionRow } from "../finances/overview";
import { personalContextId } from "./books";
import { resolveCategory } from "./categories";
import { OBJECT_CATEGORY_IDS, sniffImage, type ImageType, type ObjectCategory } from "./format";

/**
 * Objets et outils (lot 8, ADR 0034). Un objet est un élément `object` :
 * pièce, collection, marque, numéro de série, achat, valeur pour l'assurance,
 * fin de garantie, photo. La facture ou la garantie est un document des
 * Documents relié à l'objet ; l'achat, une transaction des Finances reliée.
 * Rien n'est recopié.
 */
export type InventoryObject = {
  id: string;
  name: string;
  notes: string | null;
  category: ObjectCategory;
  /** Lot 12B : la catégorie choisie (premier ou second niveau) et son chemin (« Antiquité › Horlogerie »). */
  categoryId: string | null;
  categoryPath: string | null;
  widthCm: number | null;
  heightCm: number | null;
  depthCm: number | null;
  fragile: boolean;
  room: string | null;
  collection: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  quantity: number;
  purchasedOn: string | null;
  priceCents: number | null;
  valueCents: number | null;
  warrantyUntil: string | null;
  hasPhoto: boolean;
  loanedTo: string | null;
  createdAt: Date;
};

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const euros = z.number().min(0).max(100_000_000).nullish();
const cents = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.round(value * 100));

export const objectInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  notes: text(5000),
  category: z.enum(OBJECT_CATEGORY_IDS).default("autre"),
  /** Lot 12B : la catégorie de la liste modifiable ; elle l'emporte sur `category`. */
  categoryId: z.uuid().nullish(),
  widthCm: z.number().min(0.5).max(2000).nullish(),
  heightCm: z.number().min(0.5).max(2000).nullish(),
  depthCm: z.number().min(0.5).max(2000).nullish(),
  fragile: z.boolean().default(false),
  room: text(100),
  collection: text(100),
  brand: text(100),
  model: text(200),
  serial: text(200),
  quantity: z.number().int().min(1).max(100000).default(1),
  purchasedOn: localDaySchema.nullish(),
  price: euros,
  value: euros,
  warrantyUntil: localDaySchema.nullish(),
});
export const objectPatchSchema = patchOf(objectInputSchema);

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  category: ObjectCategory;
  category_id: string | null;
  category_path: string | null;
  width_cm: string | null;
  height_cm: string | null;
  depth_cm: string | null;
  fragile: boolean;
  room: string | null;
  collection: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  quantity: number;
  purchased_on: string | null;
  price_cents: string | null;
  value_cents: string | null;
  warranty_until: string | null;
  has_photo: boolean;
  loaned_to: string | null;
  created_at: Date;
};

const SELECT = `SELECT o.item_id, i.title, i.summary, o.category, o.category_id,
       (SELECT coalesce(p.name || ' › ', '') || c.name FROM object_categories c LEFT JOIN object_categories p ON p.id = c.parent_id
         WHERE c.id = o.category_id) AS category_path,
       o.width_cm::text, o.height_cm::text, o.depth_cm::text, o.fragile, o.room, o.collection, o.brand, o.model, o.serial, o.quantity,
       o.purchased_on::text, o.price_cents, o.value_cents, o.warranty_until::text, (o.photo IS NOT NULL) AS has_photo, i.created_at,
       (SELECT l.person_name FROM loans l WHERE l.item_id = o.item_id AND l.returned_on IS NULL AND l.direction = 'out') AS loaned_to
  FROM inventory_objects o JOIN items i ON i.id = o.item_id`;

function toObject(r: Row): InventoryObject {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    category: r.category,
    categoryId: r.category_id,
    categoryPath: r.category_path,
    widthCm: r.width_cm === null ? null : Number(r.width_cm),
    heightCm: r.height_cm === null ? null : Number(r.height_cm),
    depthCm: r.depth_cm === null ? null : Number(r.depth_cm),
    fragile: r.fragile,
    room: r.room,
    collection: r.collection,
    brand: r.brand,
    model: r.model,
    serial: r.serial,
    quantity: r.quantity,
    purchasedOn: r.purchased_on,
    priceCents: r.price_cents === null ? null : Number(r.price_cents),
    valueCents: r.value_cents === null ? null : Number(r.value_cents),
    warrantyUntil: r.warranty_until,
    hasPhoto: r.has_photo,
    loanedTo: r.loaned_to,
    createdAt: r.created_at,
  };
}

export const objectFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  room: z.string().trim().max(100).optional(),
  collection: z.string().trim().max(100).optional(),
  category: z.enum(OBJECT_CATEGORY_IDS).optional(),
  /** Lot 12B : une catégorie (et ses sous-catégories) ou une sous-catégorie. */
  categoryId: z.uuid().optional(),
});

export async function listObjects(db: Queryable, filter: z.input<typeof objectFilterSchema> = {}): Promise<InventoryObject[]> {
  const f = objectFilterSchema.parse(filter);
  const like = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return (
    await db.query<Row>(
      `${SELECT}
        WHERE i.archived_at IS NULL
          AND ($1::text IS NULL OR f_unaccent(lower(i.title || ' ' || coalesce(o.brand, '') || ' ' || coalesce(o.model, '')))
                                  LIKE f_unaccent(lower($1)) ESCAPE '\\')
          AND ($2::text IS NULL OR o.room = $2) AND ($3::text IS NULL OR o.collection = $3) AND ($4::text IS NULL OR o.category = $4)
          AND ($5::uuid IS NULL OR o.category_id = $5 OR o.category_id IN (SELECT id FROM object_categories WHERE parent_id = $5))
        ORDER BY o.room NULLS LAST, i.title LIMIT 2000`,
      [like, f.room ?? null, f.collection ?? null, f.category ?? null, f.categoryId ?? null],
    )
  ).rows.map(toObject);
}

export async function getObject(db: Queryable, id: string): Promise<InventoryObject | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND o.item_id = $1`, [id])).rows[0];
  return row ? toObject(row) : null;
}

/** Pièces et collections déjà utilisées (pour les listes de choix). */
export async function objectPlaces(db: Queryable): Promise<{ rooms: string[]; collections: string[] }> {
  const rows = (
    await db.query<{ kind: "room" | "collection"; value: string }>(
      `SELECT DISTINCT 'room' AS kind, o.room AS value FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE i.archived_at IS NULL AND o.room IS NOT NULL
       UNION SELECT DISTINCT 'collection', o.collection FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE i.archived_at IS NULL AND o.collection IS NOT NULL
       ORDER BY 2`,
    )
  ).rows;
  return {
    rooms: rows.filter((r) => r.kind === "room").map((r) => r.value),
    collections: rows.filter((r) => r.kind === "collection").map((r) => r.value),
  };
}

export async function createObject(
  db: Queryable,
  input: z.input<typeof objectInputSchema>,
  actor: Actor,
  options: { source?: "sylas" | "wishlist" | "amazon" } = {},
): Promise<string> {
  const data = objectInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      { kind: "object", title: data.name, summary: data.notes, contextId: await personalContextId(client) },
      actor,
    );
    const category = await resolveCategory(client, data);
    await client.query(
      `INSERT INTO inventory_objects (item_id, category, room, collection, brand, model, serial, quantity, purchased_on, price_cents, value_cents,
                                      warranty_until, category_id, width_cm, height_cm, depth_cm, fragile)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
      [
        item.id,
        category.code,
        data.room,
        data.collection,
        data.brand,
        data.model,
        data.serial,
        data.quantity,
        data.purchasedOn ?? null,
        cents(data.price),
        cents(data.value),
        data.warrantyUntil ?? null,
        category.categoryId,
        data.widthCm ?? null,
        data.heightCm ?? null,
        data.depthCm ?? null,
        data.fragile,
      ],
    );
    await emitEvent(client, {
      type: "inventory.object_saved",
      actor,
      itemId: item.id,
      payload: { action: "created", category: category.code, source: options.source ?? "sylas" },
    });
    return item.id;
  });
}

export async function updateObject(db: Queryable, id: string, patch: z.input<typeof objectPatchSchema>, actor: Actor): Promise<void> {
  const data = objectPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = (await client.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND o.item_id = $1 FOR UPDATE OF o`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "objet introuvable");
    const current = toObject(row);
    if (data.name !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.name ? { title: data.name } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const pick = <K extends keyof typeof data>(key: K, fallback: unknown) => (data[key] !== undefined ? (data[key] ?? null) : fallback);
    const warrantyUntil = pick("warrantyUntil", current.warrantyUntil) as string | null;
    const category =
      data.categoryId !== undefined || data.category !== undefined
        ? await resolveCategory(client, { categoryId: data.categoryId, category: data.category })
        : { categoryId: current.categoryId, code: current.category };
    await client.query(
      `UPDATE inventory_objects SET category = $2, room = $3, collection = $4, brand = $5, model = $6, serial = $7, quantity = $8,
              purchased_on = $9, price_cents = $10, value_cents = $11, warranty_until = $12,
              -- Une nouvelle date de fin de garantie rouvre le rappel.
              warranty_notified_for = CASE WHEN $12::date IS DISTINCT FROM warranty_until THEN NULL ELSE warranty_notified_for END,
              category_id = $13, width_cm = $14, height_cm = $15, depth_cm = $16, fragile = $17
        WHERE item_id = $1`,
      [
        id,
        category.code,
        pick("room", current.room),
        pick("collection", current.collection),
        pick("brand", current.brand),
        pick("model", current.model),
        pick("serial", current.serial),
        data.quantity ?? current.quantity,
        pick("purchasedOn", current.purchasedOn),
        data.price !== undefined ? cents(data.price) : current.priceCents,
        data.value !== undefined ? cents(data.value) : current.valueCents,
        warrantyUntil,
        category.categoryId,
        pick("widthCm", current.widthCm),
        pick("heightCm", current.heightCm),
        pick("depthCm", current.depthCm),
        data.fragile ?? current.fragile,
      ],
    );
    await emitEvent(client, {
      type: "inventory.object_saved",
      actor,
      itemId: id,
      payload: { action: "updated", category: category.code, source: "sylas" },
    });
  });
}

export async function removeObject(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query(
      `SELECT 1 FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE o.item_id = $1 AND i.archived_at IS NULL`,
      [id],
    );
    if (!found.rowCount) throw new AppError("NOT_FOUND", "objet introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "inventory.object_removed", target: id });
  });
}

export type ObjectPhoto = { bytes: Buffer; type: ImageType };

export function checkPhoto(bytes: Buffer): ObjectPhoto {
  if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) throw new AppError("INVALID_INPUT", "photo vide ou trop lourde (5 Mo au plus)");
  const type = sniffImage(bytes);
  // HEIC (iPhone) n'est pas affichable hors de Safari : l'iPhone envoie du JPEG quand on choisit « le plus compatible ».
  if (!type) throw new AppError("INVALID_INPUT", "photo : JPEG, PNG ou WebP seulement");
  return { bytes, type };
}

export async function setObjectPhoto(db: Queryable, id: string, photo: ObjectPhoto | null, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query(`UPDATE inventory_objects SET photo = $2, photo_type = $3 WHERE item_id = $1`, [
      id,
      photo?.bytes ?? null,
      photo?.type ?? null,
    ]);
    if (!found.rowCount) throw new AppError("NOT_FOUND", "objet introuvable");
    await emitEvent(client, { type: "inventory.image_changed", actor, itemId: id, payload: { kind: "photo", removed: photo === null } });
  });
}

export async function objectPhoto(db: Queryable, id: string): Promise<ObjectPhoto | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<{ photo: Buffer; photo_type: ImageType }>(
      `SELECT o.photo, o.photo_type FROM inventory_objects o JOIN items i ON i.id = o.item_id
        WHERE o.item_id = $1 AND i.archived_at IS NULL AND o.photo IS NOT NULL`,
      [id],
    )
  ).rows[0];
  return row ? { bytes: row.photo, type: row.photo_type } : null;
}

// ── Facture et achat ─────────────────────────────────────────────────────

/** Documents reliés à l'objet (facture, garantie, notice) : liens « Pièce jointe de ». */
export async function objectDocuments(
  db: Queryable,
  id: string,
): Promise<{ linkId: string; id: string; title: string; category: string }[]> {
  return (
    await db.query<{ link_id: string; id: string; title: string; category: string }>(
      `SELECT l.id AS link_id, i.id, i.title, d.category FROM item_links l JOIN items i ON i.id = l.from_item_id JOIN documents d ON d.item_id = i.id
        WHERE l.to_item_id = $1 AND l.relation = 'attached_to' AND i.archived_at IS NULL ORDER BY i.created_at DESC`,
      [id],
    )
  ).rows.map((r) => ({ linkId: r.link_id, id: r.id, title: r.title, category: r.category }));
}

/** Factures et garanties des Documents qui ne sont reliées à rien (choix « Relier une facture »). */
export async function documentCandidates(db: Queryable, limit = 30): Promise<{ id: string; title: string; category: string }[]> {
  return (
    await db.query<{ id: string; title: string; category: string }>(
      `SELECT i.id, i.title, d.category FROM documents d JOIN items i ON i.id = d.item_id
        WHERE i.archived_at IS NULL AND d.category IN ('facture', 'garantie', 'contrat', 'autre')
        ORDER BY coalesce(d.document_date, i.created_at::date) DESC LIMIT $1`,
      [limit],
    )
  ).rows;
}

export async function attachDocument(db: Queryable, objectId: string, documentId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getObject(client, objectId))) throw new AppError("NOT_FOUND", "objet introuvable");
    const doc = await getItem(client, documentId);
    if (!doc || doc.kind !== "document" || doc.archived_at) throw new AppError("NOT_FOUND", "document introuvable");
    await linkItems(client, { fromItemId: documentId, toItemId: objectId, relation: "attached_to" }, actor);
  });
}

export async function detachDocument(db: Queryable, objectId: string, documentId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const link = (
      await client.query<{ id: string }>(
        `SELECT id FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = 'attached_to'`,
        [documentId, objectId],
      )
    ).rows[0];
    if (!link) throw new AppError("NOT_FOUND", "ce document n'est pas relié à l'objet");
    await unlinkItems(client, link.id, actor);
  });
}

export type ObjectPurchase = { linked: TransactionRow[]; suggestions: TransactionRow[] };

/**
 * L'achat d'un objet : transactions reliées (lien « Payé par »), et celles qui
 * y ressemblent (autour de la date d'achat, montant proche du prix).
 */
export async function objectPurchase(db: Queryable, id: string, today = localDate()): Promise<ObjectPurchase> {
  const object = await getObject(db, id);
  if (!object) throw new AppError("NOT_FOUND", "objet introuvable");
  const ids = (
    await db.query<{ id: string }>(
      `SELECT l.to_item_id AS id FROM item_links l JOIN items i ON i.id = l.to_item_id
        WHERE l.from_item_id = $1 AND l.relation = 'paid_by' AND i.kind = 'transaction'`,
      [id],
    )
  ).rows.map((r) => r.id);
  const linked = await transactionsByIds(db, ids);
  const known = new Set(ids);
  const around = object.purchasedOn ?? today;
  const from = addDays(around, -30);
  const to = addDays(around, 30) < today ? addDays(around, 30) : today;
  let suggestions = (await spendingBetween(db, from, to, 100)).filter((t) => !known.has(t.itemId));
  if (object.priceCents) {
    const price = object.priceCents;
    // Montant à 10 % près (frais de port, réduction) ; les plus proches d'abord.
    suggestions = suggestions
      .filter((t) => Math.abs(Math.abs(t.amountCents) - price) <= price * 0.1)
      .sort((a, b) => Math.abs(Math.abs(a.amountCents) - price) - Math.abs(Math.abs(b.amountCents) - price));
  }
  return { linked, suggestions: suggestions.slice(0, 10) };
}

export async function linkPurchase(db: Queryable, objectId: string, transactionId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getObject(client, objectId))) throw new AppError("NOT_FOUND", "objet introuvable");
    const tx = await getItem(client, transactionId);
    if (!tx || tx.kind !== "transaction") throw new AppError("NOT_FOUND", "transaction introuvable");
    await linkItems(client, { fromItemId: objectId, toItemId: transactionId, relation: "paid_by" }, actor);
  });
}

export async function unlinkPurchase(db: Queryable, objectId: string, transactionId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const link = (
      await client.query<{ id: string }>(`SELECT id FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = 'paid_by'`, [
        objectId,
        transactionId,
      ])
    ).rows[0];
    if (!link) throw new AppError("NOT_FOUND", "cette transaction n'est pas reliée à l'objet");
    await unlinkItems(client, link.id, actor);
  });
}

// ── Garanties ────────────────────────────────────────────────────────────

/** Garanties qui finissent d'ici `days` jours et dont la fin n'a pas encore été signalée. */
export async function warrantiesToRemind(db: Queryable, today: string, days: number): Promise<InventoryObject[]> {
  return (
    await db.query<Row>(
      `${SELECT} WHERE i.archived_at IS NULL AND o.warranty_until BETWEEN $1::date AND $2::date
          AND o.warranty_notified_for IS DISTINCT FROM o.warranty_until ORDER BY o.warranty_until`,
      [today, addDays(today, days)],
    )
  ).rows.map(toObject);
}

export async function markWarrantyNotified(db: Queryable, id: string, warrantyUntil: string): Promise<boolean> {
  const updated = await db.query(
    `UPDATE inventory_objects SET warranty_notified_for = $2 WHERE item_id = $1 AND warranty_notified_for IS DISTINCT FROM $2::date`,
    [id, warrantyUntil],
  );
  return (updated.rowCount ?? 0) > 0;
}
