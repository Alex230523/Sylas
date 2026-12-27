import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { isModuleEnabled } from "../../lib/modules/settings";
import { localDate } from "../../lib/time";
import { hasIban, hasName } from "./account-match";
import { lockLivePerson } from "./live-person";
import { bankAccounts } from "./person-secrets";

/**
 * Les opérations de Finances d'une personne (V7, C4, étape 14C). Une opération reliée est un lien « Concerne » ordinaire :
 * SYLAS n'en crée, n'en change et n'en supprime aucune. Les IBAN sont comparés ici, déchiffrés, jamais dans une requête
 * SQL : ils n'apparaissent donc dans aucun journal de la base.
 */
const YEARS = 3;
const LINKED_MAX = 100;
const SUGGESTED_MAX = 30;

export type Operation = { id: string; title: string; bookedOn: string; amountCents: number };
export type SuggestedOperation = Operation & {
  /** « iban » : le compte noté est dans le libellé ; « name » : le nom seulement. */
  reason: "iban" | "name";
  /** Autres personnes que cette opération peut concerner : à vérifier. */
  others: string[];
};
export type PersonOperations = {
  linked: Operation[];
  linkedTotal: number;
  receivedCents: number;
  paidCents: number;
  suggested: SuggestedOperation[];
  suggestedTotal: number;
};

type Row = {
  id: string;
  title: string;
  booked_on: string;
  amount_cents: string;
  payee: string | null;
  imported_payee: string | null;
  notes: string | null;
};
const toOperation = (r: Row): Operation => ({ id: r.id, title: r.title, bookedOn: r.booked_on, amountCents: Number(r.amount_cents) });

async function assertFinances(db: Queryable) {
  if (!(await isModuleEnabled(db, "finances"))) throw new AppError("NOT_FOUND", "Le module Finances est éteint.");
}

export async function readOperations(db: Queryable, keys: Keyring, personId: string): Promise<PersonOperations> {
  await assertFinances(db);
  const people = (
    await db.query<{ id: string; name: string }>(
      `SELECT p.item_id AS id, i.title AS name FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.merged_into IS NULL AND i.archived_at IS NULL`,
    )
  ).rows;
  const person = people.find((p) => p.id === personId);
  if (!person) throw new AppError("NOT_FOUND", "Fiche introuvable.");

  const linked = (
    await db.query<Row>(
      `SELECT t.item_id AS id, i.title, t.booked_on::text, t.amount_cents, NULL AS payee, NULL AS imported_payee, NULL AS notes
         FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
        WHERE EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = t.item_id AND l.to_item_id = $1) OR (l.to_item_id = t.item_id AND l.from_item_id = $1))
        ORDER BY t.booked_on DESC, t.item_id`,
      [personId],
    )
  ).rows.map(toOperation);

  const candidates = (
    await db.query<Row & { linked_to: string[] }>(
      `SELECT t.item_id AS id, i.title, t.booked_on::text, t.amount_cents, t.payee, t.imported_payee, t.notes,
              ARRAY(SELECT p.item_id::text FROM crm_people p JOIN item_links l
                      ON (l.from_item_id = t.item_id AND l.to_item_id = p.item_id) OR (l.to_item_id = t.item_id AND l.from_item_id = p.item_id)) AS linked_to
         FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
        WHERE NOT t.transfer AND NOT t.starting_balance AND t.booked_on >= $2::date - make_interval(years => ${YEARS})
          AND NOT EXISTS (SELECT 1 FROM crm_person_transaction_refusals r WHERE r.person_item_id = $1 AND r.transaction_item_id = t.item_id)
        ORDER BY t.booked_on DESC, t.item_id`,
      // Le jour de Bruxelles, pas celui de l'horloge de la base (UTC sur une base non réglée).
      [personId, localDate()],
    )
  ).rows;
  const accounts = await bankAccounts(db, keys);
  const mine = accounts.filter((a) => a.personId === personId);
  const names = [...new Set([person.name, ...mine.map((a) => a.holder)])];

  const suggested: SuggestedOperation[] = [];
  for (const row of candidates) {
    if (row.linked_to.includes(personId)) continue;
    const text = { payee: row.payee, importedPayee: row.imported_payee, notes: row.notes };
    const byIban = mine.some((a) => hasIban(text, a.iban));
    if (!byIban && !names.some((n) => hasName(text, n))) continue;
    const others = people.filter(
      (p) =>
        p.id !== personId &&
        (row.linked_to.includes(p.id) ||
          accounts.some((a) => a.personId === p.id && hasIban(text, a.iban)) ||
          // Un homonyme ne met pas en doute un compte exact.
          (!byIban && hasName(text, p.name))),
    );
    suggested.push({ ...toOperation(row), reason: byIban ? "iban" : "name", others: others.map((p) => p.name) });
  }
  // Les plus sûres d'abord, puis les plus récentes (l'ordre de la lecture).
  suggested.sort((a, b) => Number(b.reason === "iban") - Number(a.reason === "iban"));
  return {
    linked: linked.slice(0, LINKED_MAX),
    linkedTotal: linked.length,
    receivedCents: linked.reduce((n, o) => n + Math.max(o.amountCents, 0), 0),
    paidCents: linked.reduce((n, o) => n + Math.min(o.amountCents, 0), 0),
    suggested: suggested.slice(0, SUGGESTED_MAX),
    suggestedTotal: suggested.length,
  };
}

export const operationsInput = z.strictObject({
  personId: z.uuid(),
  transactionIds: z.array(z.uuid()).min(1).max(100),
  /** Relier, écarter la proposition, ou dissocier : l'opération, elle, ne bouge jamais. */
  decision: z.enum(["link", "refuse", "unlink"]),
});

export async function decideOperations(db: Queryable, input: z.input<typeof operationsInput>, actor: Actor): Promise<{ count: number }> {
  const { personId, decision, ...rest } = operationsInput.parse(input);
  const ids = [...new Set(rest.transactionIds)];
  await assertFinances(db);
  return withTransaction(db, async (client) => {
    await lockLivePerson(client, personId);
    const known = await client.query(
      `SELECT 1 FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL WHERE t.item_id = ANY($1::uuid[])`,
      [ids],
    );
    if (known.rowCount !== ids.length) throw new AppError("NOT_FOUND", "Une de ces opérations n'existe plus dans Finances.");
    if (decision === "link") {
      for (const id of ids) await linkItems(client, { fromItemId: id, toItemId: personId, relation: "involves" }, actor);
      await client.query(
        "DELETE FROM crm_person_transaction_refusals WHERE person_item_id = $1 AND transaction_item_id = ANY($2::uuid[])",
        [personId, ids],
      );
    } else if (decision === "unlink") {
      const links = await client.query<{ id: string }>(
        `SELECT id FROM item_links WHERE (to_item_id = $1 AND from_item_id = ANY($2::uuid[])) OR (from_item_id = $1 AND to_item_id = ANY($2::uuid[]))`,
        [personId, ids],
      );
      if (!links.rowCount) throw new AppError("NOT_FOUND", "Cette opération n'est plus reliée à la fiche.");
      for (const link of links.rows) await unlinkItems(client, link.id, actor);
    } else
      await client.query(
        `INSERT INTO crm_person_transaction_refusals (person_item_id, transaction_item_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
        [personId, ids],
      );
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "private", action: "updated" } });
    await audit(client, { actor, action: "crm.private_changed", details: { kind: "operation", change: decision, count: ids.length } });
    return { count: ids.length };
  });
}
