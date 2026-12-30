import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { notify } from "../../lib/notifications/notifications";
import { patchOf } from "../../lib/patch";
import { addShoppingForConsumable, dropShoppingForConsumable } from "../health/shopping";
import { personalContextId } from "./books";

/**
 * Consommables (30/12/2026, demande d'Alex) : ce qu'on rachète quand il n'en reste presque plus — brosses à dents,
 * flacons, piles. Pas le stock du frigo. Entamer une unité retire 1 ; quand il en reste le seuil de l'article ou
 * moins, SYLAS prévient une fois (l'épisode se referme quand le stock remonte).
 *
 * Les médicaments suivis dans Santé gardent leur stock là-bas (`health_treatments`) : rien n'est copié ici.
 */
export type Consumable = {
  id: string;
  name: string;
  notes: string | null;
  quantity: number;
  /** Prévenir quand il en reste ce nombre ou moins ; null : jamais. */
  alertAt: number | null;
  unit: string | null;
  place: string | null;
  /** Il en reste le seuil ou moins. */
  low: boolean;
  /** Le logement où il est rangé (« home », « homestead » ou un bien de Finances), ou null : voir `lodgings.ts`. */
  lodging: string | null;
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const consumableInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  notes: text(2000),
  quantity: z.number().int().min(0).max(100000).default(1),
  // « Quand il en reste 2 ou 1 » : deux par défaut.
  alertAt: z.number().int().min(0).max(1000).nullable().default(2),
  unit: text(40),
  place: text(100),
});
export const consumablePatchSchema = patchOf(consumableInputSchema);

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  quantity: number;
  alert_at: number | null;
  unit: string | null;
  place: string | null;
  low_notified_at: Date | null;
  lodging: string | null;
};

const SELECT = `SELECT c.item_id, i.title, i.summary, c.quantity, c.alert_at, c.unit, c.place, c.low_notified_at,
       coalesce(c.lodging_site, c.lodging_property_id::text) AS lodging
  FROM consumables c JOIN items i ON i.id = c.item_id`;

export const isLow = (quantity: number, alertAt: number | null) => alertAt !== null && quantity <= alertAt;

function toConsumable(r: Row): Consumable {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    quantity: r.quantity,
    alertAt: r.alert_at,
    unit: r.unit,
    place: r.place,
    low: isLow(r.quantity, r.alert_at),
    lodging: r.lodging,
  };
}

/** « 1 flacon », « 3 boîtes », « 2 unités » : le mot de l'article, accordé simplement. */
export function consumableCount(quantity: number, unit: string | null): string {
  const word = unit ?? "unité";
  return `${quantity} ${quantity > 1 && !/[sxz]$/i.test(word) ? `${word}s` : word}`;
}

/** Ceux qu'il faut racheter d'abord, puis par nom. */
export async function listConsumables(db: Queryable): Promise<Consumable[]> {
  return (await db.query<Row>(`${SELECT} WHERE i.archived_at IS NULL ORDER BY lower(i.title)`)).rows
    .map(toConsumable)
    .sort((a, b) => Number(b.low) - Number(a.low));
}

export async function getConsumable(db: Queryable, id: string): Promise<Consumable | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND c.item_id = $1`, [id])).rows[0];
  return row ? toConsumable(row) : null;
}

export async function createConsumable(db: Queryable, input: z.input<typeof consumableInputSchema>, actor: Actor): Promise<string> {
  const data = consumableInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      { kind: "consumable", title: data.name, summary: data.notes, contextId: await personalContextId(client) },
      actor,
    );
    await client.query(`INSERT INTO consumables (item_id, quantity, alert_at, unit, place) VALUES ($1, $2, $3, $4, $5)`, [
      item.id,
      data.quantity,
      data.alertAt,
      data.unit,
      data.place,
    ]);
    await emitEvent(client, { type: "inventory.consumable_saved", actor, itemId: item.id, payload: { action: "created" } });
    // Créé déjà sous son seuil : l'alerte part tout de suite, comme si on venait d'entamer le dernier.
    await settleAlert(client, item.id, data.quantity, data.alertAt, null, actor);
    return item.id;
  });
}

/**
 * L'alerte suit le stock : elle part une fois quand il passe sous le seuil, et l'épisode se referme quand il
 * remonte. Le nom reste dans SYLAS : la notification de l'iPhone peut s'afficher sur l'écran verrouillé.
 */
async function settleAlert(
  db: Queryable,
  id: string,
  quantity: number,
  alertAt: number | null,
  notifiedAt: Date | null,
  actor: Actor,
): Promise<boolean> {
  const low = isLow(quantity, alertAt);
  if (low && !notifiedAt) {
    await db.query(`UPDATE consumables SET low_notified_at = now() WHERE item_id = $1`, [id]);
    await notify(db, {
      level: "warning",
      title: quantity === 0 ? "Un consommable est fini" : "Un consommable est presque fini",
      body: "À racheter : voir Inventaire › Consommables.",
      source: actor,
      href: "/inventaire/consommables",
      itemId: id,
    });
    await emitEvent(db, { type: "inventory.consumable_low", actor, itemId: id, payload: { empty: quantity === 0 } });
    // Sous le seuil : l'article arrive aussi sur la liste de courses, sans magasin (ADR 0080).
    const name = (await db.query<{ title: string }>(`SELECT title FROM items WHERE id = $1`, [id])).rows[0]?.title;
    if (name) await addShoppingForConsumable(db, id, name, actor);
    return true;
  }
  if (!low && notifiedAt) {
    await db.query(`UPDATE consumables SET low_notified_at = NULL WHERE item_id = $1`, [id]);
    // Racheté sans passer par la liste : la ligne que SYLAS y avait mise n'a plus lieu d'être.
    await dropShoppingForConsumable(db, id, actor);
  }
  return false;
}

async function locked(db: Queryable, id: string): Promise<Row> {
  const row = (await db.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND c.item_id = $1 FOR UPDATE OF c`, [id])).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "consommable introuvable");
  return row;
}

export async function updateConsumable(
  db: Queryable,
  id: string,
  patch: z.input<typeof consumablePatchSchema>,
  actor: Actor,
): Promise<void> {
  const data = consumablePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = await locked(client, id);
    if (data.name !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.name ? { title: data.name } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const quantity = data.quantity ?? row.quantity;
    const alertAt = data.alertAt !== undefined ? data.alertAt : row.alert_at;
    await client.query(`UPDATE consumables SET quantity = $2, alert_at = $3, unit = $4, place = $5 WHERE item_id = $1`, [
      id,
      quantity,
      alertAt,
      data.unit !== undefined ? data.unit : row.unit,
      data.place !== undefined ? data.place : row.place,
    ]);
    await emitEvent(client, { type: "inventory.consumable_saved", actor, itemId: id, payload: { action: "updated" } });
    await settleAlert(client, id, quantity, alertAt, row.low_notified_at, actor);
  });
}

export const consumableMoveSchema = z.object({
  /** -1 : j'en entame un. Positif : j'en ai racheté. */
  delta: z
    .number()
    .int()
    .min(-1000)
    .max(1000)
    .refine((d) => d !== 0, "une quantité non nulle"),
});

export type ConsumableMove = { quantity: number; low: boolean; alerted: boolean };

/** Retire ou ajoute des unités. On ne descend pas sous zéro : entamer ce qu'on n'a plus est refusé, sans rien changer. */
export async function moveConsumable(
  db: Queryable,
  id: string,
  input: z.input<typeof consumableMoveSchema>,
  actor: Actor,
): Promise<ConsumableMove> {
  const { delta } = consumableMoveSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = await locked(client, id);
    const quantity = row.quantity + delta;
    if (quantity < 0) throw new AppError("CONFLICT", "Il n'en reste plus : note d'abord ce que tu as racheté.");
    if (quantity > 100000) throw new AppError("INVALID_INPUT", "quantité trop grande");
    await client.query(`UPDATE consumables SET quantity = $2 WHERE item_id = $1`, [id, quantity]);
    await emitEvent(client, {
      type: delta < 0 ? "inventory.consumable_used" : "inventory.consumable_restocked",
      actor,
      itemId: id,
      payload: { count: Math.abs(delta) },
    });
    const alerted = await settleAlert(client, id, quantity, row.alert_at, row.low_notified_at, actor);
    return { quantity, low: isLow(quantity, row.alert_at), alerted };
  });
}

export async function removeConsumable(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await locked(client, id);
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "inventory.consumable_removed", target: id });
  });
}
