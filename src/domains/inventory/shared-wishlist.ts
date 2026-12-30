import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { WISH_PRIORITIES, type WishPriority } from "./format";

/**
 * L'espace « Wishlist » des proches (lot 16, suite du 16 décembre) : les
 * envies d'Alex qu'il n'a pas encore, et le « déjà pris » d'un proche.
 *
 * La règle d'or : **Alex ne voit jamais ce qui est pris**, ni par qui — c'est
 * une surprise. Aucune page, route, requête ni notification d'Alex ne lit
 * `wish_reservations` ; l'événement du journal ne dit pas quelle envie. Les
 * autres proches, eux, le voient, pour ne pas offrir deux fois la même chose.
 *
 * La lecture passe par `sylas_shared_wishlist()` (migration 0042), sous le
 * rôle des proches : la fonction choisit les lignes et les colonnes.
 */
export type SharedWish = {
  id: string;
  name: string;
  notes: string | null;
  priceCents: number | null;
  url: string | null;
  priority: WishPriority;
  priorityLabel: string;
  category: string | null;
  /** Un proche l'a prise. */
  taken: boolean;
  /** C'est ce proche-ci : lui seul peut la rendre. */
  takenByMe: boolean;
  /** Le prénom de celui qui l'a prise, pour les autres proches. */
  takenBy: string | null;
};

type Row = {
  id: string;
  title: string;
  notes: string | null;
  price_cents: string | null;
  url: string | null;
  priority: WishPriority;
  category: string | null;
  taken: boolean;
  taken_by_me: boolean;
  taken_by: string | null;
};

// Les envies qui comptent le plus d'abord, comme dans la page Notion d'Alex.
const PRIORITY_ORDER: Record<WishPriority, number> = { high: 0, medium: 1, work: 2, goal: 3, low: 4, someday: 5 };

/** À appeler dans `withMemberScope` : hors de l'espace « Wishlist », la liste est vide. */
export async function listSharedWishes(db: Queryable): Promise<SharedWish[]> {
  const rows = (
    await db.query<Row>(
      `SELECT id, title, notes, price_cents, url, priority, category, taken, taken_by_me, taken_by
         FROM sylas_shared_wishlist() ORDER BY lower(title)`,
    )
  ).rows;
  return rows
    .map((r) => ({
      id: r.id,
      name: r.title,
      notes: r.notes,
      priceCents: r.price_cents === null ? null : Number(r.price_cents),
      url: r.url,
      priority: r.priority,
      priorityLabel: WISH_PRIORITIES[r.priority] ?? r.priority,
      category: r.category,
      taken: r.taken,
      takenByMe: r.taken_by_me,
      takenBy: r.taken && !r.taken_by_me ? r.taken_by : null,
    }))
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
}

export const wishReservationSchema = z.object({ wishId: z.uuid() });

/** Une envie qu'un proche peut prendre : pas encore obtenue par Alex, pas archivée. */
const OPEN_WISH = `SELECT 1 FROM wishes w JOIN items i ON i.id = w.item_id WHERE w.item_id = $1 AND w.obtained_on IS NULL AND i.archived_at IS NULL`;

/** « Déjà pris » : une envie à la fois par proche, et une envie n'est prise qu'une fois. */
export async function reserveWish(
  db: Queryable,
  userId: string,
  input: z.input<typeof wishReservationSchema>,
  actor: Actor,
): Promise<void> {
  const { wishId } = wishReservationSchema.parse(input);
  await withTransaction(db, async (client) => {
    if (!(await client.query(OPEN_WISH, [wishId])).rowCount) throw new AppError("NOT_FOUND", "envie introuvable");
    const inserted = await client.query(
      `INSERT INTO wish_reservations (wish_item_id, user_id) VALUES ($1, $2) ON CONFLICT (wish_item_id) DO NOTHING`,
      [wishId, userId],
    );
    if (!inserted.rowCount) throw new AppError("CONFLICT", "un autre proche l'a déjà prise");
    // Ni l'envie ni son titre : Alex lit le journal, et ce doit rester une surprise.
    await emitEvent(client, { type: "member.wish_reserved", actor, payload: {} });
  });
}

/** Le proche rend une envie qu'il avait prise (jamais celle d'un autre). */
export async function releaseWish(
  db: Queryable,
  userId: string,
  input: z.input<typeof wishReservationSchema>,
  actor: Actor,
): Promise<void> {
  const { wishId } = wishReservationSchema.parse(input);
  await withTransaction(db, async (client) => {
    const deleted = await client.query(`DELETE FROM wish_reservations WHERE wish_item_id = $1 AND user_id = $2`, [wishId, userId]);
    if (!deleted.rowCount) throw new AppError("NOT_FOUND", "tu n'as pas pris cette envie");
    await emitEvent(client, { type: "member.wish_released", actor, payload: {} });
  });
}
