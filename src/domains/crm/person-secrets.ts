import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isValidBic, isValidIban, maskIban, normalizeIban, type BankDetails } from "./bank-format";
import { lockLivePerson } from "./live-person";

/**
 * La rubrique privée d'une fiche (V7, C4, étape 14A) : notes personnelles et coordonnées bancaires, chiffrées. Un IBAN
 * ne sort qu'à la demande d'Alex, une ligne à la fois, et chaque révélation est au journal d'audit (sans la valeur).
 * Rien d'ici n'est lu par la recherche, un export, iCloud, une notification ou une IA.
 */
const context = (id: string) => `crm_person_secrets/${id}`;
const MAX_SECRETS = 50;

export type PrivateNote = { id: string; text: string; updatedAt: Date };
export type MaskedBank = { id: string; holder: string; bank: string | null; masked: string; currency: string };
type Row = { id: string; kind: "note" | "bank"; content_encrypted: string; updated_at: Date };

export async function readPrivate(db: Queryable, keys: Keyring, personId: string): Promise<{ notes: PrivateNote[]; banks: MaskedBank[] }> {
  const rows = await db.query<Row>(
    "SELECT id, kind, content_encrypted, updated_at FROM crm_person_secrets WHERE person_item_id = $1 ORDER BY created_at, id",
    [personId],
  );
  const notes: PrivateNote[] = [];
  const banks: MaskedBank[] = [];
  for (const r of rows.rows) {
    const content = JSON.parse(decryptField(keys, r.content_encrypted, context(r.id)));
    if (r.kind === "note") notes.push({ id: r.id, text: (content as { text: string }).text, updatedAt: r.updated_at });
    else {
      const b = content as BankDetails;
      banks.push({ id: r.id, holder: b.holder, bank: b.bank, masked: maskIban(b.iban), currency: b.currency });
    }
  }
  return { notes, banks };
}

/** Tous les comptes notés, en clair : pour comparer dans SYLAS seulement, jamais pour un écran. */
export async function bankAccounts(db: Queryable, keys: Keyring): Promise<{ personId: string; holder: string; iban: string }[]> {
  const rows = await db.query<{ id: string; person_item_id: string; content_encrypted: string }>(
    "SELECT id, person_item_id, content_encrypted FROM crm_person_secrets WHERE kind = 'bank'",
  );
  return rows.rows.map((r) => {
    const { holder, iban } = JSON.parse(decryptField(keys, r.content_encrypted, context(r.id))) as BankDetails;
    return { personId: r.person_item_id, holder, iban };
  });
}

const emptyToNull = (v: string | null | undefined) => v || null;
const target = { personId: z.uuid(), id: z.uuid().nullish() };
export const privateNoteInput = z.strictObject({ ...target, text: z.string().trim().min(1).max(5000) });
export const bankInput = z.strictObject({
  ...target,
  holder: z.string().trim().min(1).max(70),
  bank: z.string().trim().max(80).nullish().transform(emptyToNull),
  iban: z.string().max(60).transform(normalizeIban).refine(isValidIban, "Cet IBAN n'est pas valide : vérifie chaque chiffre."),
  bic: z
    .string()
    .max(20)
    .nullish()
    .transform((v) => emptyToNull(v?.replace(/\s/g, "").toUpperCase()))
    .refine((v) => v === null || isValidBic(v), "Ce BIC n'est pas valide."),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Devise en trois lettres, par exemple EUR.")
    .default("EUR"),
});

async function save(
  db: Queryable,
  keys: Keyring,
  data: { personId: string; id?: string | null },
  kind: Row["kind"],
  content: object,
  actor: Actor,
) {
  return withTransaction(db, async (client) => {
    await lockLivePerson(client, data.personId);
    const rows = await client.query<Row>(
      "SELECT id, kind, content_encrypted, updated_at FROM crm_person_secrets WHERE person_item_id = $1",
      [data.personId],
    );
    if (data.id && !rows.rows.some((r) => r.id === data.id && r.kind === kind))
      throw new AppError("NOT_FOUND", "Cette ligne n'existe plus.");
    if (!data.id && rows.rows.length >= MAX_SECRETS) throw new AppError("CONFLICT", "La rubrique privée de cette fiche est pleine.");
    if (kind === "bank") {
      const iban = (content as BankDetails).iban;
      const double = rows.rows.some(
        (r) =>
          r.kind === "bank" &&
          r.id !== data.id &&
          (JSON.parse(decryptField(keys, r.content_encrypted, context(r.id))) as BankDetails).iban === iban,
      );
      if (double) throw new AppError("CONFLICT", "Ce compte est déjà sur la fiche.");
    }
    const id = data.id ?? randomUUID();
    await client.query(
      `INSERT INTO crm_person_secrets (id, person_item_id, kind, content_encrypted) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET content_encrypted = excluded.content_encrypted`,
      [id, data.personId, kind, encryptField(keys, JSON.stringify(content), context(id))],
    );
    const action = data.id ? "updated" : "created";
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "private", action } });
    await audit(client, { actor, action: "crm.private_changed", details: { kind, change: action } });
    return { id };
  });
}

export async function savePrivateNote(db: Queryable, keys: Keyring, input: z.input<typeof privateNoteInput>, actor: Actor) {
  const { text, ...data } = privateNoteInput.parse(input);
  return save(db, keys, data, "note", { text }, actor);
}

export async function saveBank(db: Queryable, keys: Keyring, input: z.input<typeof bankInput>, actor: Actor) {
  const { personId, id, ...content } = bankInput.parse(input);
  return save(db, keys, { personId, id }, "bank", content satisfies BankDetails, actor);
}

/** Le compte en clair, sur un geste explicite (afficher, copier, préparer un QR). */
export async function revealBank(db: Queryable, keys: Keyring, id: string, actor: Actor): Promise<BankDetails> {
  return withTransaction(db, async (client) => {
    const row = await client.query<Row>(
      "SELECT id, kind, content_encrypted, updated_at FROM crm_person_secrets WHERE id = $1 AND kind = 'bank'",
      [id],
    );
    if (!row.rows[0]) throw new AppError("NOT_FOUND", "Ce compte n'existe plus.");
    await audit(client, { actor, action: "crm.bank_revealed", details: { id } });
    return JSON.parse(decryptField(keys, row.rows[0].content_encrypted, context(id))) as BankDetails;
  });
}

export async function removePrivate(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = await client.query<{ kind: string }>("DELETE FROM crm_person_secrets WHERE id = $1 RETURNING kind", [id]);
    if (!row.rows[0]) throw new AppError("NOT_FOUND", "Cette ligne n'existe plus.");
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "private", action: "removed" } });
    await audit(client, { actor, action: "crm.private_changed", details: { kind: row.rows[0].kind, change: "removed" } });
    return { removed: true };
  });
}
