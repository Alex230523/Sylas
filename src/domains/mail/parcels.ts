import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { notify } from "../../lib/notifications/notifications";
import { addDays, localDate } from "../../lib/time";

/**
 * Colis attendus (automatisation « Colis et retours ») : le tri IA extrait
 * d'un mail de commande ou d'expédition le marchand, le numéro de commande,
 * le suivi et les dates ; un même colis est retrouvé par (marchand, commande)
 * ou par son numéro de suivi, et mis à jour au fil des mails.
 *
 * Délai de retour : 14 jours après la livraison (droit de rétractation de
 * l'Union européenne pour un achat à distance), estimé depuis la livraison
 * prévue ou la commande tant que la livraison n'est pas connue. SYLAS rappelle
 * 2 jours avant la fin.
 */
export const RETURN_DAYS = 14;
export const REMINDER_DAYS_BEFORE = 2;

export type ParcelStatus = "ordered" | "shipped" | "delivered" | "returned" | "cancelled";

export type ParcelExtract = {
  merchant: string;
  orderNumber: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: "ordered" | "shipped" | "delivered" | "cancelled";
  orderedOn: string | null;
  expectedOn: string | null;
  deliveredOn: string | null;
};

const STATUS_ORDER: Record<ParcelStatus, number> = { ordered: 0, shipped: 1, delivered: 2, returned: 3, cancelled: 3 };

export function returnUntil(parcel: { deliveredOn: string | null; expectedOn: string | null; orderedOn: string | null }): string | null {
  const base = parcel.deliveredOn ?? parcel.expectedOn ?? parcel.orderedOn;
  return base ? addDays(base, RETURN_DAYS) : null;
}

type ParcelRow = {
  item_id: string;
  merchant: string;
  order_number: string | null;
  carrier: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  ordered_on: string | null;
  expected_on: string | null;
  delivered_on: string | null;
  return_until: string | null;
  status: ParcelStatus;
};

/** Crée ou met à jour le colis décrit par un mail ; le relie au mail. */
export async function upsertParcelFromMail(
  client: PoolClient,
  extract: ParcelExtract,
  mail: { itemId: string; contextId: string | null; receivedOn: string },
  actor: Actor,
): Promise<{ itemId: string; created: boolean } | null> {
  const merchant = extract.merchant.trim();
  if (!merchant) return null;
  const existing = (
    await client.query<ParcelRow>(
      `SELECT item_id, merchant, order_number, carrier, tracking_number, tracking_url, ordered_on, expected_on, delivered_on,
              return_until, status
         FROM parcels
        WHERE (order_number IS NOT NULL AND lower(merchant) = lower($1) AND order_number = $2)
           OR (tracking_number IS NOT NULL AND tracking_number = $3)
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [merchant, extract.orderNumber, extract.trackingNumber],
    )
  ).rows[0];

  if (!existing) {
    if (extract.status === "cancelled") return null;
    const orderedOn = extract.orderedOn ?? (extract.status === "ordered" ? mail.receivedOn : null);
    const deliveredOn = extract.deliveredOn ?? (extract.status === "delivered" ? mail.receivedOn : null);
    const item = await createItem(
      client,
      {
        kind: "parcel",
        title: `${merchant}${extract.orderNumber ? ` · commande ${extract.orderNumber}` : ""}`,
        contextId: mail.contextId,
        occurredAt: new Date(`${orderedOn ?? mail.receivedOn}T12:00:00Z`),
      },
      actor,
    );
    await client.query(
      `INSERT INTO parcels (item_id, merchant, order_number, carrier, tracking_number, tracking_url, ordered_on, expected_on,
         delivered_on, return_until, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        item.id,
        merchant,
        extract.orderNumber,
        extract.carrier,
        extract.trackingNumber,
        extract.trackingUrl,
        orderedOn,
        extract.expectedOn,
        deliveredOn,
        returnUntil({ deliveredOn, expectedOn: extract.expectedOn, orderedOn }),
        extract.status,
      ],
    );
    await linkItems(client, { fromItemId: item.id, toItemId: mail.itemId, relation: "created_from" }, actor);
    await emitEvent(client, { type: "parcel.updated", actor, itemId: item.id, payload: { status: extract.status } });
    return { itemId: item.id, created: true };
  }

  // Un mail plus ancien (relu dans le désordre) ne fait jamais reculer l'état d'un colis.
  const status: ParcelStatus = STATUS_ORDER[extract.status] > STATUS_ORDER[existing.status] ? extract.status : existing.status;
  const deliveredOn = existing.delivered_on ?? extract.deliveredOn ?? (status === "delivered" ? mail.receivedOn : null);
  const next = {
    carrier: existing.carrier ?? extract.carrier,
    trackingNumber: existing.tracking_number ?? extract.trackingNumber,
    trackingUrl: existing.tracking_url ?? extract.trackingUrl,
    orderNumber: existing.order_number ?? extract.orderNumber,
    expectedOn: extract.expectedOn ?? existing.expected_on,
    deliveredOn,
  };
  await client.query(
    `UPDATE parcels SET carrier = $2, tracking_number = $3, tracking_url = $4, order_number = $5, expected_on = $6,
       delivered_on = $7, return_until = $8, status = $9
     WHERE item_id = $1`,
    [
      existing.item_id,
      next.carrier,
      next.trackingNumber,
      next.trackingUrl,
      next.orderNumber,
      next.expectedOn,
      next.deliveredOn,
      returnUntil({ deliveredOn: next.deliveredOn, expectedOn: next.expectedOn, orderedOn: existing.ordered_on }),
      status,
    ],
  );
  await linkItems(client, { fromItemId: existing.item_id, toItemId: mail.itemId, relation: "related" }, actor);
  if (status !== existing.status) {
    await emitEvent(client, { type: "parcel.updated", actor, itemId: existing.item_id, payload: { status } });
  }
  return { itemId: existing.item_id, created: false };
}

export type Parcel = {
  itemId: string;
  title: string;
  merchant: string;
  orderNumber: string | null;
  carrier: string | null;
  trackingUrl: string | null;
  status: ParcelStatus;
  orderedOn: string | null;
  expectedOn: string | null;
  deliveredOn: string | null;
  returnUntil: string | null;
};

/** Colis en route, et colis livrés encore dans leur délai de retour. */
export async function listOpenParcels(db: Queryable, today = localDate()): Promise<Parcel[]> {
  const rows = (
    await db.query<ParcelRow & { title: string }>(
      `SELECT p.item_id, i.title, p.merchant, p.order_number, p.carrier, p.tracking_number, p.tracking_url, p.ordered_on,
              p.expected_on, p.delivered_on, p.return_until, p.status
         FROM parcels p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL
          AND (p.status IN ('ordered', 'shipped') OR (p.status = 'delivered' AND p.return_until >= $1::date))
        ORDER BY p.status = 'delivered', coalesce(p.expected_on, p.return_until, p.ordered_on) NULLS LAST
        LIMIT 50`,
      [today],
    )
  ).rows;
  return rows.map((r) => ({
    itemId: r.item_id,
    title: r.title,
    merchant: r.merchant,
    orderNumber: r.order_number,
    carrier: r.carrier,
    trackingUrl: r.tracking_url,
    status: r.status,
    orderedOn: r.ordered_on,
    expectedOn: r.expected_on,
    deliveredOn: r.delivered_on,
    returnUntil: r.return_until,
  }));
}

/** Un colis, quel que soit son état (la fenêtre d'un colis livré, retourné ou annulé reste lisible). */
export async function getParcel(db: Queryable, itemId: string): Promise<(Parcel & { trackingNumber: string | null }) | null> {
  if (!z.uuid().safeParse(itemId).success) return null;
  const r = (
    await db.query<ParcelRow & { title: string }>(
      `SELECT p.item_id, i.title, p.merchant, p.order_number, p.carrier, p.tracking_number, p.tracking_url, p.ordered_on::text,
              p.expected_on::text, p.delivered_on::text, p.return_until::text, p.status
         FROM parcels p JOIN items i ON i.id = p.item_id
        WHERE p.item_id = $1 AND i.archived_at IS NULL`,
      [itemId],
    )
  ).rows[0];
  if (!r) return null;
  return {
    itemId: r.item_id,
    title: r.title,
    merchant: r.merchant,
    orderNumber: r.order_number,
    carrier: r.carrier,
    trackingNumber: r.tracking_number,
    trackingUrl: r.tracking_url,
    status: r.status,
    orderedOn: r.ordered_on,
    expectedOn: r.expected_on,
    deliveredOn: r.delivered_on,
    returnUntil: r.return_until,
  };
}

export const parcelStatusSchema = z.enum(["ordered", "shipped", "delivered", "returned", "cancelled"]);

/** Alex corrige l'état d'un colis (reçu, retourné, annulé). */
export async function setParcelStatus(
  db: Queryable,
  itemId: string,
  status: ParcelStatus,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ status: ParcelStatus; delivered_on: string | null; expected_on: string | null; ordered_on: string | null }>(
        `SELECT status, delivered_on, expected_on, ordered_on FROM parcels WHERE item_id = $1 FOR UPDATE`,
        [itemId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    if (row.status === status) return;
    const deliveredOn = status === "delivered" ? (row.delivered_on ?? today) : row.delivered_on;
    await client.query(`UPDATE parcels SET status = $2, delivered_on = $3, return_until = $4 WHERE item_id = $1`, [
      itemId,
      status,
      deliveredOn,
      returnUntil({ deliveredOn, expectedOn: row.expected_on, orderedOn: row.ordered_on }),
    ]);
    await emitEvent(client, { type: "parcel.updated", actor, itemId, payload: { status } });
  });
}

/**
 * Rappel « délai de retour bientôt fini » pour les colis livrés dont la fin du
 * délai tombe dans les 2 prochains jours. Une seule fois par colis.
 */
export async function sendReturnReminders(pool: Pool, today = localDate()): Promise<number> {
  const due = (
    await pool.query<{ item_id: string; merchant: string; return_until: string }>(
      `SELECT p.item_id, p.merchant, p.return_until::text FROM parcels p JOIN items i ON i.id = p.item_id
        WHERE p.status = 'delivered' AND p.return_reminded_at IS NULL AND i.archived_at IS NULL
          AND p.return_until BETWEEN $1::date AND $1::date + $2::int`,
      [today, REMINDER_DAYS_BEFORE],
    )
  ).rows;
  for (const parcel of due) {
    await withTransaction(pool, async (client) => {
      const claimed = await client.query(
        `UPDATE parcels SET return_reminded_at = now() WHERE item_id = $1 AND return_reminded_at IS NULL`,
        [parcel.item_id],
      );
      if (!claimed.rowCount) return;
      await notify(client, {
        level: "info",
        title: "Délai de retour bientôt fini",
        body: `${parcel.merchant} : retour possible jusqu'au ${parcel.return_until.split("-").reverse().join("/")}.`,
        href: `/elements/${parcel.item_id}`,
        itemId: parcel.item_id,
        source: "automation:colis-et-retours",
        push: true,
      });
    });
  }
  return due.length;
}
