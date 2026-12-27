import { z } from "zod";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import type { PropertyKind } from "./property-format";
import { RULE_DIRECTION_IDS, type MovementSource, type RuleDirection } from "./property-ledger-format";

/**
 * Montants réels d'un bien (ADR 0071) : ce qui a vraiment été reçu et payé.
 *
 * Un mouvement vient de quatre sources, lues ensemble, jamais recopiées :
 * - une transaction d'Actual **reliée** au bien par un lien universel ;
 * - une transaction reliée à un **problème** du bien (la facture du plombier) ;
 * - une transaction que désigne une **règle** du bien : son libellé contient un texte ;
 * - un mouvement **saisi à la main**, pour ce qu'Actual ne voit pas.
 *
 * Une même transaction ne compte qu'une fois par bien (le lien l'emporte sur la
 * règle). Un événement dit qu'un mouvement ou une règle a changé, jamais un
 * libellé ni un montant.
 */
export type Movement = {
  /** Identifiant de la transaction (élément) ou du mouvement saisi. */
  id: string;
  propertyId: string;
  source: MovementSource;
  date: string;
  amountCents: number;
  label: string;
};

export type Rule = { id: string; propertyId: string; pattern: string; direction: RuleDirection };

const euros = z.number().positive().max(1_000_000_000);

export const movementInputSchema = z.object({
  bookedOn: localDaySchema,
  /** Montant positif ; `direction` dit s'il est reçu ou payé. */
  amount: euros,
  direction: z.enum(["in", "out"]),
  label: z.string().trim().min(1, "libellé requis").max(200),
});

export const ruleInputSchema = z.object({
  pattern: z.string().trim().min(3, "au moins trois caractères").max(120),
  direction: z.enum(RULE_DIRECTION_IDS).default("any"),
});

type Row = { property_id: string; id: string; booked_on: string; amount_cents: string; label: string };

const ORDER: MovementSource[] = ["link", "issue", "rule", "manual"];

/**
 * Les mouvements d'un bien (ou de tous) sur une période, du plus récent au
 * plus ancien. Quatre lectures, quel que soit le nombre de biens.
 */
export async function listMovements(db: Queryable, from: string, to: string, propertyId?: string): Promise<Movement[]> {
  const params = [propertyId ?? null, from, to];
  const live = `JOIN items pi ON pi.id = p.item_id AND pi.archived_at IS NULL`;
  const tx = `JOIN items ti ON ti.id = t.item_id AND ti.archived_at IS NULL`;
  const period = `($1::uuid IS NULL OR p.item_id = $1) AND t.booked_on BETWEEN $2::date AND $3::date AND NOT t.starting_balance`;
  const [linked, viaIssue, ruled, manual] = await Promise.all([
    db.query<Row>(
      `SELECT p.item_id AS property_id, t.item_id AS id, t.booked_on::text, t.amount_cents, ti.title AS label
         FROM properties p ${live}
         JOIN item_links l ON p.item_id IN (l.from_item_id, l.to_item_id)
         JOIN finance_transactions t ON t.item_id = CASE WHEN l.from_item_id = p.item_id THEN l.to_item_id ELSE l.from_item_id END
         ${tx}
        WHERE ${period}`,
      params,
    ),
    db.query<Row>(
      `SELECT p.item_id AS property_id, t.item_id AS id, t.booked_on::text, t.amount_cents, ti.title AS label
         FROM properties p ${live}
         JOIN property_issues s ON s.property_id = p.item_id
         JOIN items si ON si.id = s.item_id AND si.archived_at IS NULL
         JOIN item_links l ON s.item_id IN (l.from_item_id, l.to_item_id)
         JOIN finance_transactions t ON t.item_id = CASE WHEN l.from_item_id = s.item_id THEN l.to_item_id ELSE l.from_item_id END
         ${tx}
        WHERE ${period}`,
      params,
    ),
    db.query<Row>(
      `SELECT p.item_id AS property_id, t.item_id AS id, t.booked_on::text, t.amount_cents, ti.title AS label
         FROM properties p ${live}
         JOIN property_tx_rules r ON r.property_id = p.item_id
         JOIN finance_transactions t ON (r.direction = 'any' OR (r.direction = 'in') = (t.amount_cents > 0))
         ${tx} AND position(r.pattern IN f_unaccent(lower(ti.title))) > 0
        WHERE ${period}`,
      params,
    ),
    db.query<Row>(
      `SELECT p.item_id AS property_id, m.id, m.booked_on::text, m.amount_cents, m.label
         FROM properties p ${live}
         JOIN property_movements m ON m.property_id = p.item_id
        WHERE ($1::uuid IS NULL OR p.item_id = $1) AND m.booked_on BETWEEN $2::date AND $3::date`,
      params,
    ),
  ]);
  const seen = new Set<string>();
  const movements: Movement[] = [];
  [linked.rows, viaIssue.rows, ruled.rows, manual.rows].forEach((rows, index) => {
    for (const r of rows) {
      // Une transaction reliée et désignée par une règle (ou par deux règles) ne compte qu'une fois par bien.
      const key = `${r.property_id}:${r.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      movements.push({
        id: r.id,
        propertyId: r.property_id,
        source: ORDER[index]!,
        date: r.booked_on,
        amountCents: Number(r.amount_cents),
        label: r.label,
      });
    }
  });
  return movements.sort((a, b) => b.date.localeCompare(a.date) || a.label.localeCompare(b.label));
}

export async function listRules(db: Queryable, propertyId?: string): Promise<Rule[]> {
  return (
    await db.query<{ id: string; property_id: string; pattern: string; direction: RuleDirection }>(
      `SELECT r.id, r.property_id, r.pattern, r.direction
         FROM property_tx_rules r JOIN items i ON i.id = r.property_id AND i.archived_at IS NULL
        WHERE ($1::uuid IS NULL OR r.property_id = $1) ORDER BY r.created_at`,
      [propertyId ?? null],
    )
  ).rows.map((r) => ({ id: r.id, propertyId: r.property_id, pattern: r.pattern, direction: r.direction }));
}

async function lockProperty(db: Queryable, id: string): Promise<PropertyKind> {
  const row = (
    await db.query<{ kind: PropertyKind }>(
      `SELECT p.kind FROM properties p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF p`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "bien introuvable");
  return row.kind;
}

type Part = "movement" | "rule";

async function changed(db: Queryable, propertyId: string, kind: PropertyKind, part: Part, action: "created" | "removed", actor: Actor) {
  await emitEvent(db, { type: "finance.property_changed", actor, itemId: propertyId, payload: { part, action, kind } });
}

export async function createMovement(
  db: Queryable,
  propertyId: string,
  input: z.input<typeof movementInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = movementInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const kind = await lockProperty(client, propertyId);
    const cents = Math.round(data.amount * 100) * (data.direction === "in" ? 1 : -1);
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO property_movements (property_id, booked_on, amount_cents, label) VALUES ($1, $2, $3, $4) RETURNING id`,
        [propertyId, data.bookedOn, cents, data.label],
      )
    ).rows[0]!.id;
    await changed(client, propertyId, kind, "movement", "created", actor);
    return id;
  });
}

async function removeRow(
  db: Queryable,
  table: "property_movements" | "property_tx_rules",
  part: Part,
  id: string,
  actor: Actor,
  missing: string,
) {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ property_id: string }>(
        `SELECT x.property_id FROM ${table} x JOIN items i ON i.id = x.property_id AND i.archived_at IS NULL WHERE x.id = $1 FOR UPDATE OF x`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", missing);
    const kind = await lockProperty(client, row.property_id);
    await client.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
    await changed(client, row.property_id, kind, part, "removed", actor);
  });
}

export const removeMovement = (db: Queryable, id: string, actor: Actor) =>
  removeRow(db, "property_movements", "movement", id, actor, "mouvement introuvable");

/**
 * Ajoute une règle : toute transaction dont le libellé contient ce texte
 * (sans tenir compte des majuscules ni des accents) compte pour le bien. La
 * règle se lit à chaque affichage : rien n'est écrit sur les transactions, et
 * la retirer suffit à tout défaire.
 */
export async function createRule(db: Queryable, propertyId: string, input: z.input<typeof ruleInputSchema>, actor: Actor): Promise<string> {
  const data = ruleInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const kind = await lockProperty(client, propertyId);
    const row = (
      await client.query<{ id: string }>(
        `INSERT INTO property_tx_rules (property_id, pattern, direction) VALUES ($1, f_unaccent(lower($2)), $3)
         ON CONFLICT (property_id, pattern, direction) DO NOTHING RETURNING id`,
        [propertyId, data.pattern, data.direction],
      )
    ).rows[0];
    if (!row) throw new AppError("CONFLICT", "cette règle existe déjà pour ce bien");
    await changed(client, propertyId, kind, "rule", "created", actor);
    return row.id;
  });
}

export const removeRule = (db: Queryable, id: string, actor: Actor) =>
  removeRow(db, "property_tx_rules", "rule", id, actor, "règle introuvable");

export type TransactionCandidate = { id: string; date: string; amountCents: number; label: string };

/**
 * Transactions récentes à proposer pour un rattachement à la main : celles des
 * `days` derniers jours que le bien ne compte pas déjà, les plus récentes d'abord.
 */
export async function transactionCandidates(
  db: Queryable,
  propertyId: string,
  today: string,
  days = 120,
  limit = 80,
): Promise<TransactionCandidate[]> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  const counted = new Set((await listMovements(db, from, today, propertyId)).map((m) => m.id));
  const rows = (
    await db.query<{ id: string; booked_on: string; amount_cents: string; title: string }>(
      `SELECT t.item_id AS id, t.booked_on::text, t.amount_cents, i.title
         FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
        WHERE t.booked_on BETWEEN $1::date AND $2::date AND NOT t.starting_balance AND NOT t.transfer
        ORDER BY t.booked_on DESC, i.title LIMIT $3`,
      [from, today, limit + counted.size],
    )
  ).rows;
  return rows
    .filter((r) => !counted.has(r.id))
    .slice(0, limit)
    .map((r) => ({ id: r.id, date: r.booked_on, amountCents: Number(r.amount_cents), label: r.title }));
}
