import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { AISLE_IDS, aisleOrder, type AisleId } from "./shopping-aisles";

/**
 * Listes de courses par magasin (ADR 0080). Un magasin, pour Alex, c'est une
 * liste avec un nom : « Colruyt », « Brico », « Pharmacie ». Un article sans
 * liste est « à ranger » ; c'est là qu'arrive ce que SYLAS ajoute seul.
 *
 * Une liste se relie à un rendez-vous de l'agenda : en ouvrant le rendez-vous,
 * on retrouve la liste. Rien n'est écrit dans l'agenda.
 *
 * Un événement dit ce qui s'est passé, jamais le nom d'une liste ni d'un article.
 */
export type ShoppingListEvent = { id: string; title: string; start: Date | null; allDay: boolean; recurring: boolean };

export type ShoppingList = {
  id: string;
  name: string;
  /** Articles encore à acheter dans cette liste. */
  open: number;
  /** Le rendez-vous relié et sa prochaine date ; `start` vide : il est passé. */
  event: ShoppingListEvent | null;
  /** Les rayons dans l'ordre de ce magasin (tous, l'ordre habituel à défaut). */
  aisles: AisleId[];
};

/** Le mot qui désigne « à ranger » dans une adresse (`/courses?liste=a-ranger`). */
export const UNFILED = "a-ranger";
export const UNFILED_LABEL = "À ranger";

const nameSchema = z.string().trim().min(1, "nom requis").max(60);
export const shoppingListInputSchema = z.object({ name: nameSchema });

type ListRow = {
  id: string;
  name: string;
  open: number;
  event_id: string | null;
  aisle_order: string[];
  event_title: string | null;
  event_start: Date | null;
  all_day: boolean | null;
  recurring: boolean | null;
};

// Le rendez-vous relié ne compte que s'il existe encore dans un calendrier suivi et n'est pas annulé.
const LISTS = `SELECT l.id, l.name, l.aisle_order,
       (SELECT count(*) FROM shopping_list_items s WHERE s.list_id = l.id AND s.done_at IS NULL)::int AS open,
       e.item_id AS event_id, i.title AS event_title, e.recurring,
       nx.starts_at AS event_start, coalesce(nx.all_day, e.all_day) AS all_day
  FROM shopping_lists l
  LEFT JOIN calendar_events e ON e.item_id = l.event_item_id AND e.status <> 'cancelled' AND e.sync_state <> 'pending_delete'
  LEFT JOIN items i ON i.id = e.item_id AND i.archived_at IS NULL
  LEFT JOIN LATERAL (
    SELECT o.starts_at, o.all_day FROM calendar_occurrences o
     WHERE o.event_item_id = e.item_id AND o.ends_at >= $1 ORDER BY o.starts_at LIMIT 1
  ) nx ON true`;

const toList = (r: ListRow): ShoppingList => ({
  id: r.id,
  name: r.name,
  open: r.open,
  aisles: aisleOrder(r.aisle_order),
  event:
    r.event_id && r.event_title !== null
      ? { id: r.event_id, title: r.event_title, start: r.event_start, allDay: r.all_day ?? false, recurring: r.recurring ?? false }
      : null,
});

/** Les listes, par nom. */
export async function listShoppingLists(db: Queryable, now = new Date()): Promise<ShoppingList[]> {
  return (await db.query<ListRow>(`${LISTS} ORDER BY lower(l.name) LIMIT 100`, [now])).rows.map(toList);
}

const changed = (
  db: Queryable,
  actor: Actor,
  action: "list_created" | "list_renamed" | "list_removed" | "list_linked" | "list_unlinked" | "list_ordered" | "moved",
) => emitEvent(db, { type: "shopping.list_changed", actor, payload: { action, automatic: false } });

async function nameTaken(db: Queryable, name: string, except: string | null): Promise<boolean> {
  const row = await db.query(`SELECT 1 FROM shopping_lists WHERE lower(btrim(name)) = lower($1) AND ($2::uuid IS NULL OR id <> $2)`, [
    name,
    except,
  ]);
  return Boolean(row.rowCount);
}

export async function createShoppingList(db: Queryable, input: z.input<typeof shoppingListInputSchema>, actor: Actor): Promise<string> {
  const { name } = shoppingListInputSchema.parse(input);
  if (name.toLowerCase() === UNFILED_LABEL.toLowerCase())
    throw new AppError("INVALID_INPUT", "ce nom est déjà celui des articles sans liste");
  return withTransaction(db, async (client) => {
    if (await nameTaken(client, name, null)) throw new AppError("CONFLICT", "une liste porte déjà ce nom");
    if ((await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM shopping_lists`)).rows[0]!.n >= 100) {
      throw new AppError("INVALID_INPUT", "100 listes au plus");
    }
    const id = (await client.query<{ id: string }>(`INSERT INTO shopping_lists (name) VALUES ($1) RETURNING id`, [name])).rows[0]!.id;
    await changed(client, actor, "list_created");
    return id;
  });
}

async function lockList(db: Queryable, id: string): Promise<void> {
  const found = z.uuid().safeParse(id).success
    ? (await db.query(`SELECT 1 FROM shopping_lists WHERE id = $1 FOR UPDATE`, [id])).rowCount
    : 0;
  if (!found) throw new AppError("NOT_FOUND", "liste introuvable");
}

export async function renameShoppingList(
  db: Queryable,
  id: string,
  input: z.input<typeof shoppingListInputSchema>,
  actor: Actor,
): Promise<void> {
  const { name } = shoppingListInputSchema.parse(input);
  if (name.toLowerCase() === UNFILED_LABEL.toLowerCase())
    throw new AppError("INVALID_INPUT", "ce nom est déjà celui des articles sans liste");
  await withTransaction(db, async (client) => {
    await lockList(client, id);
    if (await nameTaken(client, name, id)) throw new AppError("CONFLICT", "une liste porte déjà ce nom");
    await client.query(`UPDATE shopping_lists SET name = $2 WHERE id = $1`, [id, name]);
    await changed(client, actor, "list_renamed");
  });
}

/** Supprime une liste : ses articles ne sont pas perdus, ils retournent « à ranger ». */
export async function removeShoppingList(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockList(client, id);
    await client.query(`DELETE FROM shopping_lists WHERE id = $1`, [id]);
    await changed(client, actor, "list_removed");
  });
}

/** Relie une liste à un rendez-vous de l'agenda, ou retire le lien (`eventId` vide). */
export async function linkShoppingListEvent(db: Queryable, id: string, eventId: string | null, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockList(client, id);
    if (eventId !== null) {
      const event = z.uuid().safeParse(eventId).success
        ? (
            await client.query(
              `SELECT 1 FROM calendar_events e JOIN items i ON i.id = e.item_id AND i.archived_at IS NULL WHERE e.item_id = $1`,
              [eventId],
            )
          ).rowCount
        : 0;
      if (!event) throw new AppError("INVALID_INPUT", "ce rendez-vous n'existe pas (ou plus)");
    }
    await client.query(`UPDATE shopping_lists SET event_item_id = $2 WHERE id = $1`, [id, eventId]);
    await changed(client, actor, eventId ? "list_linked" : "list_unlinked");
  });
}

export const aisleOrderInputSchema = z.object({
  aisles: z
    .array(z.enum(AISLE_IDS))
    .max(AISLE_IDS.length)
    .refine((ids) => new Set(ids).size === ids.length, "un rayon ne peut apparaître qu'une fois"),
});

/** Fixe l'ordre des rayons d'une liste (celui du magasin) ; tableau vide : l'ordre habituel. */
export async function setShoppingListAisles(
  db: Queryable,
  id: string,
  input: z.input<typeof aisleOrderInputSchema>,
  actor: Actor,
): Promise<void> {
  const { aisles } = aisleOrderInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    await lockList(client, id);
    await client.query(`UPDATE shopping_lists SET aisle_order = $2::text[] WHERE id = $1`, [id, aisles]);
    await changed(client, actor, "list_ordered");
  });
}

/** Range un article dans une liste, ou le remet « à ranger » (`listId` vide). */
export async function moveShoppingItem(db: Queryable, itemId: string, listId: string | null, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(itemId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    if (listId !== null) await lockList(client, listId);
    const moved = await client.query(`UPDATE shopping_list_items SET list_id = $2 WHERE id = $1`, [itemId, listId]);
    if (!moved.rowCount) throw new AppError("NOT_FOUND");
    await changed(client, actor, "moved");
  });
}

export type EventShoppingList = { id: string; name: string; items: { label: string; quantity: string | null }[] };

/** Les listes reliées à un rendez-vous, avec ce qu'il reste à y acheter. */
export async function shoppingListsOfEvent(db: Queryable, eventId: string): Promise<EventShoppingList[]> {
  if (!z.uuid().safeParse(eventId).success) return [];
  const lists = (
    await db.query<{ id: string; name: string }>(`SELECT id, name FROM shopping_lists WHERE event_item_id = $1 ORDER BY lower(name)`, [
      eventId,
    ])
  ).rows;
  if (lists.length === 0) return [];
  const items = (
    await db.query<{ list_id: string; label: string; quantity: string | null }>(
      `SELECT list_id, label, quantity FROM shopping_list_items WHERE list_id = ANY($1::uuid[]) AND done_at IS NULL ORDER BY created_at`,
      [lists.map((l) => l.id)],
    )
  ).rows;
  return lists.map((l) => ({
    ...l,
    items: items.filter((i) => i.list_id === l.id).map((i) => ({ label: i.label, quantity: i.quantity })),
  }));
}
