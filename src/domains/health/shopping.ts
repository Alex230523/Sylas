import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { AISLE_IDS, guessAisle, shoppingKey, type AisleId } from "./shopping-aisles";

/**
 * Liste de courses (choix d'Alex au lot 3 : dans SYLAS seulement). Alex y
 * ajoute ce qu'il veut ; la règle « Rappels de prise et stock » y met un
 * complément NON discret dont le stock est bas, une seule fois tant que la
 * ligne n'est pas cochée. Une ligne n'est pas un élément : la liste se vide
 * et se remplit sans encombrer la recherche. Les listes par magasin sont dans
 * `shopping-lists.ts` ; ce que SYLAS ajoute seul arrive sans liste, « à ranger ».
 */
export type ShoppingItem = {
  id: string;
  label: string;
  quantity: string | null;
  addedBy: "owner" | "automation";
  done: boolean;
  /** Coché ces douze dernières heures : le mode magasin ne montre « dans le panier » que les courses en cours. */
  inBasket: boolean;
  createdAt: Date;
  /** Le rayon choisi par Alex, sinon celui deviné d'après le nom (un rachat de complément : hygiène et pharmacie). */
  aisle: AisleId;
  /** La liste (le magasin) où l'article est rangé ; `null` : « à ranger ». */
  listId: string | null;
  /** Le consommable de l'inventaire dont le stock bas a posé cette ligne ; l'acheter le remet en stock. */
  consumableId: string | null;
};

type Row = {
  id: string;
  label: string;
  quantity: string | null;
  added_by: "owner" | "automation";
  done_at: Date | null;
  created_at: Date;
  aisle: AisleId | null;
  in_basket: boolean;
  list_id: string | null;
  consumable_item_id: string | null;
};

const COLUMNS =
  "id, label, quantity, added_by, done_at, created_at, aisle, coalesce(done_at > now() - interval '12 hours', false) AS in_basket, list_id, consumable_item_id";

const toItem = (r: Row): ShoppingItem => ({
  id: r.id,
  label: r.label,
  quantity: r.quantity,
  addedBy: r.added_by,
  done: r.done_at !== null,
  inBasket: r.in_basket,
  createdAt: r.created_at,
  // Un rachat de complément : hygiène et pharmacie. Un consommable : d'après son nom, comme un article ordinaire.
  aisle: r.aisle ?? (r.added_by === "automation" && !r.consumable_item_id ? "hygiene" : guessAisle(r.label)),
  listId: r.list_id,
  consumableId: r.consumable_item_id,
});

/** Lignes à acheter, puis celles cochées ces 7 derniers jours. */
export async function listShopping(db: Queryable): Promise<ShoppingItem[]> {
  const rows = await db.query<Row>(
    `SELECT ${COLUMNS} FROM shopping_list_items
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
  /** Absent : SYLAS devine le rayon d'après le nom. */
  aisle: z.enum(AISLE_IDS).nullish(),
  /** La liste (le magasin) ; absente : l'article est « à ranger ». */
  listId: z.uuid().nullish(),
});

export async function addShoppingItem(db: Queryable, input: z.input<typeof shoppingInputSchema>, actor: Actor): Promise<ShoppingItem> {
  const data = shoppingInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (data.listId && !(await client.query(`SELECT 1 FROM shopping_lists WHERE id = $1`, [data.listId])).rowCount) {
      throw new AppError("INVALID_INPUT", "cette liste n'existe pas (ou plus)");
    }
    const row = (
      await client.query<Row>(
        `INSERT INTO shopping_list_items (label, quantity, aisle, list_id, added_by) VALUES ($1, $2, $3, $4, 'owner')
         RETURNING ${COLUMNS}`,
        [data.label, data.quantity, data.aisle ?? null, data.listId ?? null],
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

/**
 * Ajout par l'inventaire : un consommable passé sous son seuil arrive sur la liste, sans magasin
 * (« à ranger »). Une seule ligne ouverte par consommable (index unique) ; rien non plus si Alex a
 * déjà écrit le même article lui-même. Retourne false si rien n'a été ajouté.
 */
export async function addShoppingForConsumable(db: Queryable, consumableId: string, label: string, actor: Actor): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const key = shoppingKey(label);
    const open = (await client.query<{ label: string }>(`SELECT label FROM shopping_list_items WHERE done_at IS NULL`)).rows;
    if (key && open.some((row) => shoppingKey(row.label) === key)) return false;
    const inserted = await client.query(
      `INSERT INTO shopping_list_items (label, consumable_item_id, added_by) VALUES ($1, $2, 'automation')
       ON CONFLICT (consumable_item_id) WHERE done_at IS NULL AND consumable_item_id IS NOT NULL DO NOTHING`,
      [label.slice(0, 200), consumableId],
    );
    if (!inserted.rowCount) return false;
    await emitEvent(client, { type: "shopping.list_changed", actor, payload: { action: "added", automatic: true } });
    return true;
  });
}

/** Le stock est remonté sans passer par la liste : la ligne posée par SYLAS, pas encore cochée, s'en va. */
export async function dropShoppingForConsumable(db: Queryable, consumableId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const deleted = await client.query(
      `DELETE FROM shopping_list_items WHERE consumable_item_id = $1 AND done_at IS NULL AND added_by = 'automation'`,
      [consumableId],
    );
    if (deleted.rowCount)
      await emitEvent(client, { type: "shopping.list_changed", actor, payload: { action: "removed", automatic: true } });
  });
}

export async function setShoppingDone(db: Queryable, id: string, done: boolean, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    if (!done) {
      // Décocher une ligne de rachat alors que la règle en a déjà remis une : on garderait deux fois la même chose.
      const duplicate = await client.query(
        `SELECT 1 FROM shopping_list_items s
           JOIN shopping_list_items o
             ON o.id <> s.id AND (o.treatment_item_id = s.treatment_item_id OR o.consumable_item_id = s.consumable_item_id)
          WHERE s.id = $1 AND o.done_at IS NULL`,
        [id],
      );
      if (duplicate.rowCount) throw new AppError("CONFLICT", "ce produit est déjà sur la liste");
    }
    // L'état d'avant, lu sous verrou : cocher deux fois de suite ne compte qu'un achat.
    const before = (
      await client.query<{ label: string; aisle: AisleId | null; was_done: boolean; automatic: boolean }>(
        `SELECT label, aisle, done_at IS NOT NULL AS was_done, treatment_item_id IS NOT NULL OR added_by = 'automation' AS automatic
           FROM shopping_list_items WHERE id = $1 FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!before) throw new AppError("NOT_FOUND");
    await client.query(`UPDATE shopping_list_items SET done_at = CASE WHEN $2 THEN now() END WHERE id = $1`, [id, done]);
    // « Souvent achetés » : un achat de plus, ou un de moins si la case est décochée (coché par erreur).
    // Un rachat posé par la règle de stock n'y entre pas : son nom vient de la santé.
    const key = shoppingKey(before.label);
    if (!before.automatic && key && before.was_done !== done) {
      if (done) {
        await client.query(
          `INSERT INTO shopping_history (label_key, label, aisle, times, last_bought_at) VALUES ($1, $2, $3, 1, now())
           ON CONFLICT (label_key) DO UPDATE
             SET times = shopping_history.times + 1, label = EXCLUDED.label, last_bought_at = now(),
                 aisle = coalesce(EXCLUDED.aisle, shopping_history.aisle)`,
          [key, before.label, before.aisle],
        );
      } else {
        await client.query(`UPDATE shopping_history SET times = greatest(times - 1, 0) WHERE label_key = $1`, [key]);
      }
    }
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

/** Ce que « vider » concerne : tout, les articles « à ranger », ou une liste. */
export const clearScopeSchema = z.object({ list: z.union([z.literal("a-ranger"), z.uuid()]).optional() });

/** Retire les lignes cochées : toutes, ou seulement celles d'une liste (fin des courses dans un magasin). */
export async function clearDoneShopping(db: Queryable, actor: Actor, scope: z.input<typeof clearScopeSchema> = {}): Promise<number> {
  const { list } = clearScopeSchema.parse(scope);
  return withTransaction(db, async (client) => {
    const deleted =
      list === undefined
        ? await client.query(`DELETE FROM shopping_list_items WHERE done_at IS NOT NULL`)
        : list === "a-ranger"
          ? await client.query(`DELETE FROM shopping_list_items WHERE done_at IS NOT NULL AND list_id IS NULL`)
          : await client.query(`DELETE FROM shopping_list_items WHERE done_at IS NOT NULL AND list_id = $1`, [list]);
    if (deleted.rowCount)
      await emitEvent(client, { type: "shopping.list_changed", actor, payload: { action: "cleared", automatic: false } });
    return deleted.rowCount ?? 0;
  });
}

export type FrequentItem = { label: string; aisle: AisleId | null; times: number };

/** Au moins deux achats : une seule fois ne dit pas encore « souvent ». */
const FREQUENT_MIN = 2;

/** « Souvent achetés » : les articles cochés le plus souvent, sauf ceux déjà sur la liste. */
export async function listFrequentShopping(db: Queryable, limit = 8): Promise<FrequentItem[]> {
  const [history, open] = await Promise.all([
    db.query<{ label_key: string; label: string; aisle: AisleId | null; times: number }>(
      `SELECT label_key, label, aisle, times FROM shopping_history WHERE times >= $1 ORDER BY times DESC, last_bought_at DESC LIMIT $2`,
      // De la marge : ceux déjà sur la liste sont retirés ensuite.
      [FREQUENT_MIN, limit + 40],
    ),
    db.query<{ label: string }>(`SELECT label FROM shopping_list_items WHERE done_at IS NULL`),
  ]);
  const onList = new Set(open.rows.map((r) => shoppingKey(r.label)));
  return history.rows
    .filter((r) => !onList.has(r.label_key))
    .slice(0, limit)
    .map((r) => ({ label: r.label, aisle: r.aisle, times: r.times }));
}
