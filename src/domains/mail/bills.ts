import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";

/**
 * Factures reçues par mail (plan unique 21) : « Marquer payée » est un statut
 * LOCAL. SYLAS ne vire rien et n'écrit aucune transaction : la dépense
 * arrivera par la banque, dans Actual Budget, et la fenêtre la retrouve par
 * sa communication structurée quand elle y est.
 */

export type BillPayment = { paidOn: string };

export async function getBillPayment(db: Queryable, mailItemId: string): Promise<BillPayment | null> {
  if (!z.uuid().safeParse(mailItemId).success) return null;
  const row = (await db.query<{ paid_on: string }>(`SELECT paid_on::text FROM mail_bill_payments WHERE mail_item_id = $1`, [mailItemId]))
    .rows[0];
  return row ? { paidOn: row.paid_on } : null;
}

/**
 * Note la facture payée et range le mail (traité) : il quitte « À traiter » et le fil du jour.
 * Deux appuis ne notent qu'une fois : la date du premier reste.
 */
export async function markBillPaid(db: Queryable, mailItemId: string, actor: Actor, today = localDate()): Promise<BillPayment> {
  if (!z.uuid().safeParse(mailItemId).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const mail = (
      await client.query<{ type: string | null }>(
        `SELECT t.type FROM mail_messages m JOIN mail_triage t ON t.item_id = m.item_id WHERE m.item_id = $1 FOR UPDATE OF m`,
        [mailItemId],
      )
    ).rows[0];
    if (!mail) throw new AppError("NOT_FOUND");
    if (mail.type !== "facture") throw new AppError("INVALID_INPUT", "ce mail n'est pas une facture");
    const inserted = await client.query<{ paid_on: string }>(
      `INSERT INTO mail_bill_payments (mail_item_id, paid_on) VALUES ($1, $2) ON CONFLICT (mail_item_id) DO NOTHING RETURNING paid_on::text`,
      [mailItemId, today],
    );
    if (!inserted.rowCount) return (await getBillPayment(client, mailItemId))!;
    await client.query(`UPDATE mail_messages SET handled_at = coalesce(handled_at, now()) WHERE item_id = $1`, [mailItemId]);
    await emitEvent(client, { type: "mail.bill_paid", actor, itemId: mailItemId, payload: {} });
    return { paidOn: inserted.rows[0]!.paid_on };
  });
}

export type BillOutflow = { itemId: string; bookedOn: string; amountCents: number };

/**
 * La sortie déjà passée par la banque pour cette communication (12 chiffres), depuis la réception
 * du mail. Les séparateurs (« +++ », « / », espaces) sont ignorés des deux côtés.
 */
export async function findBillOutflow(db: Queryable, digits: string, since: string): Promise<BillOutflow | null> {
  if (!/^\d{12}$/.test(digits)) return null;
  const row = (
    await db.query<{ item_id: string; booked_on: string; amount_cents: string }>(
      `SELECT t.item_id, t.booked_on::text, t.amount_cents::text
         FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
        WHERE t.amount_cents < 0 AND t.booked_on >= $2::date
          AND regexp_replace(coalesce(t.notes, '') || ' ' || coalesce(t.imported_payee, ''), '[/+*.-]', '', 'g') ~ ('(^|[^0-9])' || $1 || '([^0-9]|$)')
        ORDER BY t.booked_on
        LIMIT 1`,
      [digits, since],
    )
  ).rows[0];
  return row ? { itemId: row.item_id, bookedOn: row.booked_on, amountCents: Number(row.amount_cents) } : null;
}
