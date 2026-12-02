import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";

/**
 * Liste de courses (choix d'Alex au lot 3 : dans SYLAS seulement). Alex y
 * ajoute ce qu'il veut ; la règle « Rappels de prise et stock » y met un
 * complément NON discret dont le stock est bas, une seule fois tant que la
 * ligne n'est pas cochée. Une ligne n'est pas un élément : la liste se vide
 * et se remplit sans encombrer la recherche.
 */
export type ShoppingItem = {
  id: string;
  label: string;
  quantity: string | null;
  addedBy: "owner" | "automation";
  done: boolean;
  createdAt: Date;
};

type Row = { id: string; label: string; quantity: string | null; added_by: "owner" | "automation"; done_at: Date | null; created_at: Date };

const toItem = (r: Row): ShoppingItem => ({
  id: r.id,
  label: r.label,
  quantity: r.quantity,
  addedBy: r.added_by,
  done: r.done_at !== null,
  createdAt: r.created_at,
});

/** Lignes à acheter, puis celles cochées ces 7 derniers jours. */
export async function listShopping(db: Queryable): Promise<ShoppingItem[]> {
  const rows = await db.query<Row>(
    `SELECT id, label, quantity, added_by, done_at, created_at FROM shopping_list_items
      WHERE done_at IS NULL OR done_at > now() - interval '7 days'
      ORDER BY (done_at IS NOT NULL), created_at`,
  );
  return rows.rows.map(toItem);
}

export async function countOpenShopping(db: Queryable): Promise<number> {
  return (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM shopping_list_items WHERE done_at IS NULL`)).rows[0]!.n;
}

export const shoppingInputSchema = z.object({
  label: z.string().trim().min(1).max(200),
  quantity: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v || null),
});

export async function addShoppingItem(db: Queryable, input: z.input<typeof shoppingInputSchema>, actor: Actor): Promise<ShoppingItem> {
  const data = shoppingInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<Row>(
        `INSERT INTO shopping_list_items (label, quantity, added_by) VALUES ($1, $2, 'owner')
         RETURNING id, label, quantity, added_by, done_at, created_at`,
        [data.label, data.quantity],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "shopping.list_changed", actor, payload: { action: "added", automatic: false } });
    return toItem(row);
  });
}

/**
 * Ajout par la règle « Rappels de prise et stock » : une seule ligne ouverte
 * par traitement (index unique). Retourne false si elle y est déjà.
 */
export async function addShoppingForTreatment(db: Queryable, treatmentId: string, label: string, actor: Actor): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const inserted = await client.query(
      `INSERT INTO shopping_list_items (label, treatment_item_id, added_by) VALUES ($1, $2, 'automation')
       ON CONFLICT (treatment_item_id) WHERE done_at IS NULL AND treatment_item_id IS NOT NULL DO NOTHING`,
      [label.slice(0, 200), treatmentId],
    );
    if (!inserted.rowCount) return false;
    await emitEvent(client, { type: "shopping.list_changed", actor, payload: { action: "added", automatic: true } });
    return true;
  });
}

export async function setShoppingDone(db: Queryable, id: string, done: boolean, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    if (!done) {
      // Décocher une ligne de rachat alors que la règle en a déjà remis une : on garderait deux fois la même chose.
      const duplicate = await client.query(
        `SELECT 1 FROM shopping_list_items s JOIN shopping_list_items o ON o.treatment_item_id = s.treatment_item_id AND o.id <> s.id
          WHERE s.id = $1 AND o.done_at IS NULL`,
        [id],
      );
      if (duplicate.rowCount) throw new AppError("CONFLICT", "ce produit est déjà sur la liste");
    }
    const updated = await client.query(`UPDATE shopping_list_items SET done_at = CASE WHEN $2 THEN now() END WHERE id = $1`, [id, done]);
    if (!updated.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, {
      type: "shopping.list_changed",
      actor,
      payload: { action: done ? "checked" : "unchecked", automatic: false },
    });
  });
}

export async function removeShoppingItem(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const deleted = await client.query(`DELETE FROM shopping_list_items WHERE id = $1`, [id]);
    if (!deleted.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "shopping.list_changed", actor, payload: { action: "removed", automatic: false } });
  });
}

/** Retire les lignes cochées. */
export async function clearDoneShopping(db: Queryable, actor: Actor): Promise<number> {
  return withTransaction(db, async (client) => {
    const deleted = await client.query(`DELETE FROM shopping_list_items WHERE done_at IS NOT NULL`);
    if (deleted.rowCount)
      await emitEvent(client, { type: "shopping.list_changed", actor, payload: { action: "cleared", automatic: false } });
    return deleted.rowCount ?? 0;
  });
}
