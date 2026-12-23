import type { Queryable } from "../../lib/db";

/** Une dépense réelle qui pourrait correspondre à une facture : un montant exact d'abord, puis la date la plus proche. */
export type ExpenseCandidate = { id: string; title: string; bookedOn: string; amountEur: number; exact: boolean };

/**
 * Dépenses déjà relevées autour d'une date (Communication V7, 12.2) : on RELIE une dépense existante, on n'en crée
 * jamais une seconde. Virements internes et soldes de départ écartés.
 */
export async function expensesNear(
  db: Queryable,
  input: { around: Date; amountCents: number | null; words: string[]; limit?: number },
): Promise<ExpenseCandidate[]> {
  const rows = (
    await db.query<{ item_id: string; title: string; booked_on: string; amount_cents: string; exact: boolean }>(
      `SELECT t.item_id, i.title, t.booked_on::text, t.amount_cents, ($2::bigint IS NOT NULL AND t.amount_cents = -$2::bigint) AS exact
         FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
        WHERE t.amount_cents < 0 AND NOT t.transfer AND NOT t.starting_balance
          AND t.booked_on BETWEEN $1::date - 45 AND $1::date + 90
        ORDER BY ($2::bigint IS NOT NULL AND t.amount_cents = -$2::bigint) DESC,
                 EXISTS (SELECT 1 FROM unnest($3::text[]) w WHERE position(w IN lower(i.title)) > 0) DESC,
                 abs(t.booked_on - $1::date), t.item_id
        LIMIT $4`,
      [input.around, input.amountCents, input.words, input.limit ?? 8],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.item_id,
    title: r.title,
    bookedOn: r.booked_on,
    amountEur: Math.abs(Number(r.amount_cents)) / 100,
    exact: r.exact,
  }));
}
