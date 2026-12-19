import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { parseCsv } from "../sport/strava-archive";
import { createObject } from "./objects";

/**
 * Commandes Amazon (lot 20, exports RGPD) : Alex demande une copie de ses
 * données à Amazon et dépose `Retail.OrderHistory.1.csv` (dossier « Your
 * Orders » du zip) dans Réglages › Exports. Chaque article attend son TRI :
 * « Ajouter à l'inventaire » crée un objet (date d'achat, prix, fin de la
 * garantie légale de deux ans), « Ignorer » le range. Rien n'est ajouté tout
 * seul : la plupart des commandes sont des consommables.
 *
 * Pas de double saisie : les montants ne deviennent PAS des dépenses (elles
 * arrivent déjà par la banque, dans Actual Budget) ; un article déjà trié
 * n'est pas reproposé par un export plus récent.
 */
export const LEGAL_WARRANTY_YEARS = 2;

export type AmazonLine = {
  orderId: string;
  productKey: string;
  orderedOn: string;
  productName: string;
  quantity: number;
  unitPriceCents: number | null;
  currency: string | null;
};

export type AmazonParse = { lines: AmazonLine[]; rows: number; cancelled: number; unreadable: number };

const COLUMNS = {
  orderId: ["order id"],
  date: ["order date"],
  name: ["product name", "title"],
  asin: ["asin", "asin/isbn"],
  quantity: ["quantity", "original quantity"],
  unitPrice: ["unit price", "purchase price per unit"],
  currency: ["currency"],
  status: ["order status"],
} as const;

/** « 2024-03-15T10:22:33Z » (export actuel) ou « 03/15/2024 » (ancien rapport, à l'américaine) → jour à Bruxelles. */
export function amazonDay(value: string): string | null {
  const v = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|UTC|[+-]\d{2}:?\d{2})?)?/i.exec(v);
  if (iso) {
    if (iso[4] && iso[5]) {
      const zone = /^(Z|UTC)$/i.test(iso[5]) ? "Z" : iso[5];
      const at = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}${zone}`);
      if (!Number.isNaN(at.getTime())) return localDate(at);
    }
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  if (us && Number(us[1]) <= 12 && Number(us[2]) <= 31) return `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
  return null;
}

/** « 29.99 », « 1,299.00 », « EUR 29,99 », « Not Available » → centimes ou null. */
export function amazonCents(value: string): number | null {
  const v = value.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(v) || v.startsWith("-")) return null;
  const lastSep = Math.max(v.lastIndexOf("."), v.lastIndexOf(","));
  // Un séparateur suivi de trois chiffres est celui des milliers (« 1,299 »).
  const decimals = lastSep >= 0 && v.length - lastSep - 1 !== 3 ? v.slice(lastSep + 1) : "";
  const whole = (decimals ? v.slice(0, lastSep) : v).replace(/[.,]/g, "");
  const cents = Number(whole) * 100 + Math.round(Number(`0.${decimals || "0"}`) * 100);
  return Number.isFinite(cents) && cents <= 10_000_000_000 ? cents : null;
}

/** Lit l'historique de commandes : un article par commande, quantités additionnées. Pur. */
export function parseAmazonOrders(csv: string): AmazonParse {
  const rows = parseCsv(csv);
  const header = (rows[0] ?? []).map((c) => c.trim().toLowerCase());
  const col = (names: readonly string[]) => header.findIndex((h) => names.includes(h));
  const c = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, col(names)])) as Record<keyof typeof COLUMNS, number>;
  if (c.orderId < 0 || c.date < 0 || c.name < 0) {
    throw new AppError("INVALID_INPUT", "ce n'est pas l'historique de commandes d'Amazon (colonnes Order ID, Order Date, Product Name)");
  }
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");
  const byKey = new Map<string, AmazonLine>();
  let count = 0;
  let cancelled = 0;
  let unreadable = 0;
  for (const row of rows.slice(1)) {
    if (row.every((v) => !v.trim())) continue;
    count++;
    if (/cancel|annul|storn/i.test(cell(row, c.status))) {
      cancelled++;
      continue;
    }
    const orderId = cell(row, c.orderId).slice(0, 60);
    const orderedOn = amazonDay(cell(row, c.date));
    const productName = cell(row, c.name).replace(/\s+/g, " ").slice(0, 500);
    if (!orderId || !orderedOn || !productName || /^not available$/i.test(productName)) {
      unreadable++;
      continue;
    }
    const asin = cell(row, c.asin).toUpperCase();
    const productKey = /^[A-Z0-9]{10}$/.test(asin) ? asin : `n:${createHash("sha256").update(productName).digest("hex").slice(0, 24)}`;
    const quantity = Math.min(Math.max(Number.parseInt(cell(row, c.quantity), 10) || 1, 1), 100000);
    const currency = /^[A-Z]{3}$/.test(cell(row, c.currency).toUpperCase()) ? cell(row, c.currency).toUpperCase() : null;
    const key = `${orderId}\u0000${productKey}`;
    const known = byKey.get(key);
    // Un article livré en plusieurs colis apparaît sur plusieurs lignes.
    if (known) known.quantity = Math.min(known.quantity + quantity, 100000);
    else
      byKey.set(key, {
        orderId,
        productKey,
        orderedOn,
        productName,
        quantity,
        unitPriceCents: amazonCents(cell(row, c.unitPrice)),
        currency,
      });
  }
  return { lines: [...byKey.values()], rows: count, cancelled, unreadable };
}

export type AmazonImportReport = { rows: number; added: number; alreadyKnown: number; cancelled: number; unreadable: number };

export async function importAmazonOrders(db: Queryable, csv: string, actor: Actor): Promise<AmazonImportReport> {
  const parsed = parseAmazonOrders(csv);
  return withTransaction(db, async (client) => {
    let added = 0;
    for (const l of parsed.lines) {
      const inserted = await client.query(
        `INSERT INTO amazon_order_lines (order_id, product_key, ordered_on, product_name, quantity, unit_price_cents, currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (order_id, product_key) DO NOTHING`,
        [l.orderId, l.productKey, l.orderedOn, l.productName, l.quantity, l.unitPriceCents, l.currency],
      );
      added += inserted.rowCount ?? 0;
    }
    const report = {
      rows: parsed.rows,
      added,
      alreadyKnown: parsed.lines.length - added,
      cancelled: parsed.cancelled,
      unreadable: parsed.unreadable,
    };
    // Des comptes, jamais un nom d'article.
    await emitEvent(client, { type: "inventory.amazon_imported", actor, payload: { lines: added, alreadyKnown: report.alreadyKnown } });
    return report;
  });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function amazonReportText(r: AmazonImportReport): string {
  const parts = [`${plural(r.added, "article à trier", "articles à trier")}`];
  if (r.alreadyKnown) parts.push(plural(r.alreadyKnown, "déjà importé", "déjà importés"));
  if (r.cancelled) parts.push(plural(r.cancelled, "commande annulée ignorée", "commandes annulées ignorées"));
  if (r.unreadable) parts.push(plural(r.unreadable, "ligne illisible", "lignes illisibles"));
  return `${parts.join(", ")}.`;
}

export type PendingAmazonLine = {
  id: string;
  orderId: string;
  orderedOn: string;
  productName: string;
  quantity: number;
  unitPriceCents: number | null;
  currency: string | null;
};

/** Les articles à trier, les plus récents d'abord, et combien il y en a en tout. */
export async function pendingAmazonLines(db: Queryable, limit = 30): Promise<{ lines: PendingAmazonLine[]; total: number }> {
  const [rows, total] = await Promise.all([
    db.query<{
      id: string;
      order_id: string;
      ordered_on: string;
      product_name: string;
      quantity: number;
      unit_price_cents: string | null;
      currency: string | null;
    }>(
      `SELECT id, order_id, ordered_on::text, product_name, quantity, unit_price_cents, currency FROM amazon_order_lines
        WHERE status = 'pending' ORDER BY ordered_on DESC, product_name LIMIT $1`,
      [limit],
    ),
    db.query<{ n: string }>(`SELECT count(*) AS n FROM amazon_order_lines WHERE status = 'pending'`),
  ]);
  return {
    total: Number(total.rows[0]?.n ?? 0),
    lines: rows.rows.map((r) => ({
      id: r.id,
      orderId: r.order_id,
      orderedOn: r.ordered_on,
      productName: r.product_name,
      quantity: r.quantity,
      unitPriceCents: r.unit_price_cents === null ? null : Number(r.unit_price_cents),
      currency: r.currency,
    })),
  };
}

/** Fin de la garantie légale : même jour, deux ans plus tard (le 29 février devient le 28). */
export function legalWarrantyEnd(purchasedOn: string): string {
  const [y, m, d] = purchasedOn.split("-").map(Number) as [number, number, number];
  const year = y + LEGAL_WARRANTY_YEARS;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${year}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export const addAmazonLineSchema = z.object({ lineId: z.uuid() });

/** « Ajouter à l'inventaire » : un objet avec la date d'achat, le prix (en euros seulement) et la fin de garantie. */
export async function addAmazonLine(
  db: Queryable,
  input: z.input<typeof addAmazonLineSchema>,
  actor: Actor,
): Promise<{ objectId: string }> {
  const { lineId } = addAmazonLineSchema.parse(input);
  return withTransaction(db, async (client) => {
    const line = (
      await client.query<{
        order_id: string;
        ordered_on: string;
        product_name: string;
        quantity: number;
        unit_price_cents: string | null;
        currency: string | null;
      }>(
        `SELECT order_id, ordered_on::text, product_name, quantity, unit_price_cents, currency FROM amazon_order_lines
          WHERE id = $1 AND status = 'pending' FOR UPDATE`,
        [lineId],
      )
    ).rows[0];
    if (!line) throw new AppError("NOT_FOUND", "article introuvable ou déjà trié");
    // Un prix en dollars ou en livres n'est pas un prix en euros : on le laisse vide plutôt que faux.
    const euros = line.unit_price_cents !== null && (line.currency ?? "EUR") === "EUR" ? Number(line.unit_price_cents) / 100 : null;
    const objectId = await createObject(
      client,
      {
        name: line.product_name.slice(0, 200),
        notes: `Commande Amazon ${line.order_id}`,
        quantity: line.quantity,
        purchasedOn: line.ordered_on,
        price: euros,
        warrantyUntil: legalWarrantyEnd(line.ordered_on),
      },
      actor,
      { source: "amazon" },
    );
    await client.query(`UPDATE amazon_order_lines SET status = 'added', object_id = $2, sorted_at = now() WHERE id = $1`, [
      lineId,
      objectId,
    ]);
    await emitEvent(client, { type: "inventory.amazon_sorted", actor, payload: { decision: "added", lines: 1 } });
    return { objectId };
  });
}

export const ignoreAmazonLinesSchema = z.union([
  z.object({ lineIds: z.array(z.uuid()).min(1).max(500) }),
  z.object({ everything: z.literal(true) }),
]);

/** « Ignorer » un article, ou tous ceux qui restent à trier. */
export async function ignoreAmazonLines(
  db: Queryable,
  input: z.input<typeof ignoreAmazonLinesSchema>,
  actor: Actor,
): Promise<{ ignored: number }> {
  const data = ignoreAmazonLinesSchema.parse(input);
  return withTransaction(db, async (client) => {
    const result =
      "everything" in data
        ? await client.query(`UPDATE amazon_order_lines SET status = 'ignored', sorted_at = now() WHERE status = 'pending'`)
        : await client.query(
            `UPDATE amazon_order_lines SET status = 'ignored', sorted_at = now() WHERE status = 'pending' AND id = ANY($1::uuid[])`,
            [data.lineIds],
          );
    const ignored = result.rowCount ?? 0;
    if (!ignored) throw new AppError("NOT_FOUND", "aucun article à trier");
    await emitEvent(client, { type: "inventory.amazon_sorted", actor, payload: { decision: "ignored", lines: ignored } });
    return { ignored };
  });
}

export type OrderContents = { items: { name: string; quantity: number }[]; totalCents: number | null; currency: string | null };

/**
 * Le contenu d'une commande Amazon d'après l'export déposé (plan unique 21 : la fenêtre d'un colis).
 * Le total n'est rendu que si chaque article a un prix, dans une seule devise : sinon il serait faux.
 */
export async function orderContents(db: Queryable, orderId: string): Promise<OrderContents | null> {
  const rows = (
    await db.query<{ product_name: string; quantity: number; unit_price_cents: string | null; currency: string | null }>(
      `SELECT product_name, quantity, unit_price_cents::text, currency FROM amazon_order_lines WHERE order_id = $1 ORDER BY product_name`,
      [orderId],
    )
  ).rows;
  if (!rows.length) return null;
  const currencies = new Set(rows.map((r) => r.currency));
  const priced = rows.every((r) => r.unit_price_cents !== null) && currencies.size === 1 && !currencies.has(null);
  return {
    items: rows.map((r) => ({ name: r.product_name, quantity: r.quantity })),
    totalCents: priced ? rows.reduce((sum, r) => sum + Number(r.unit_price_cents) * r.quantity, 0) : null,
    currency: priced ? rows[0]!.currency : null,
  };
}
