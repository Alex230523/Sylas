import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { clearDoneShopping, clearScopeSchema } from "../health/shopping";
import { moveConsumable } from "./consumables";

/**
 * Fin des courses avec le stock (ADR 0080) : les consommables achetés remontent en stock, puis le
 * panier est rangé, le tout dans une seule transaction. Seule une ligne posée par le stock bas, et
 * cochée, peut remettre du stock : un article ordinaire ne touche à aucun consommable.
 */
export const finishShoppingSchema = clearScopeSchema.extend({
  restock: z
    .array(z.object({ id: z.uuid(), count: z.number().int().min(1).max(1000) }))
    .max(100)
    .default([]),
});

export type FinishedShopping = { removed: number; restocked: number };

export async function finishShopping(
  db: Queryable,
  actor: Actor,
  input: z.input<typeof finishShoppingSchema> = {},
): Promise<FinishedShopping> {
  const { list, restock } = finishShoppingSchema.parse(input);
  if (new Set(restock.map((r) => r.id)).size !== restock.length) throw new AppError("INVALID_INPUT", "un article ne se range qu'une fois");
  return withTransaction(db, async (client) => {
    for (const { id, count } of restock) {
      const row = (
        await client.query<{ consumable_item_id: string | null; list_id: string | null }>(
          `SELECT consumable_item_id, list_id FROM shopping_list_items WHERE id = $1 AND done_at IS NOT NULL FOR UPDATE`,
          [id],
        )
      ).rows[0];
      const inScope = row && (list === undefined || (list === "a-ranger" ? row.list_id === null : row.list_id === list));
      if (!row?.consumable_item_id || !inScope) throw new AppError("INVALID_INPUT", "cet article n'est pas un consommable du panier");
      await moveConsumable(client, row.consumable_item_id, { delta: count }, actor);
    }
    return { removed: await clearDoneShopping(client, actor, { list }), restocked: restock.length };
  });
}
