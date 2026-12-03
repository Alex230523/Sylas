import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { archiveExternalItem } from "../../lib/items/items";
import type { RemoteAddressBookInfo } from "./remote";

/**
 * Carnets d'adresses du compte de contacts (iCloud n'en a qu'un, « Card »),
 * découverts à chaque synchronisation. Réglages d'Alex : synchronisé ou non,
 * carnet où créer les nouvelles personnes.
 */
export type AddressBook = {
  id: string;
  connectorId: string;
  remoteUrl: string;
  displayName: string;
  syncEnabled: boolean;
  writable: boolean;
  isDefault: boolean;
  lastSyncedAt: Date | null;
  removedAt: Date | null;
  personCount: number;
};

type AddressBookRecord = {
  id: string;
  connector_id: string;
  remote_url: string;
  display_name: string;
  sync_enabled: boolean;
  writable: boolean;
  is_default: boolean;
  last_synced_at: Date | null;
  removed_at: Date | null;
  person_count: number;
};

const SELECT_BOOK = `
  SELECT b.id, b.connector_id, b.remote_url, b.display_name, b.sync_enabled, b.writable, b.is_default, b.last_synced_at, b.removed_at,
         (SELECT count(*) FROM crm_people p JOIN items i ON i.id = p.item_id
           WHERE p.address_book_id = b.id AND i.archived_at IS NULL)::int AS person_count
    FROM crm_address_books b`;

function toBook(r: AddressBookRecord): AddressBook {
  return {
    id: r.id,
    connectorId: r.connector_id,
    remoteUrl: r.remote_url,
    displayName: r.display_name,
    syncEnabled: r.sync_enabled,
    writable: r.writable,
    isDefault: r.is_default,
    lastSyncedAt: r.last_synced_at,
    removedAt: r.removed_at,
    personCount: r.person_count,
  };
}

export async function listAddressBooks(db: Queryable, options: { includeRemoved?: boolean } = {}): Promise<AddressBook[]> {
  const rows = await db.query<AddressBookRecord>(
    `${SELECT_BOOK} WHERE $1 OR b.removed_at IS NULL ORDER BY b.removed_at NULLS FIRST, b.display_name`,
    [options.includeRemoved ?? false],
  );
  return rows.rows.map(toBook);
}

/**
 * Carnet où créer une personne : celui choisi, sinon le carnet par défaut,
 * sinon le premier modifiable ; null s'il n'y en a aucun (personne « locale »).
 */
export async function writableAddressBookFor(
  db: Queryable,
  addressBookId?: string | null,
): Promise<{ id: string; connectorId: string; remoteUrl: string } | null> {
  const books = (await listAddressBooks(db)).filter((b) => b.writable && b.syncEnabled);
  const chosen = addressBookId ? books.find((b) => b.id === addressBookId) : (books.find((b) => b.isDefault) ?? books[0]);
  if (addressBookId && !chosen) throw new AppError("INVALID_INPUT", "ce carnet de contacts n'accepte pas d'écriture");
  return chosen ? { id: chosen.id, connectorId: chosen.connectorId, remoteUrl: chosen.remoteUrl } : null;
}

/**
 * Met la liste locale à jour d'après celle du serveur : nouveaux carnets
 * ajoutés (synchronisés), noms suivis, carnets disparus marqués « retirés »
 * et leurs personnes archivées (leurs données du CRM restent en base).
 */
export async function syncAddressBookList(
  client: PoolClient,
  connectorId: string,
  remote: RemoteAddressBookInfo[],
  actor: Actor,
): Promise<void> {
  const seen: string[] = [];
  for (const book of remote) {
    seen.push(book.url);
    await client.query(
      `INSERT INTO crm_address_books (connector_id, remote_url, display_name)
       VALUES ($1, $2, $3)
       ON CONFLICT (connector_id, remote_url) DO UPDATE SET display_name = EXCLUDED.display_name, removed_at = NULL`,
      [connectorId, book.url, book.displayName.slice(0, 120) || "Contacts"],
    );
  }
  const removed = await client.query<{ id: string }>(
    `UPDATE crm_address_books SET removed_at = now(), is_default = false, ctag = NULL
      WHERE connector_id = $1 AND removed_at IS NULL AND NOT (remote_url = ANY($2::text[]))
      RETURNING id`,
    [connectorId, seen],
  );
  for (const { id } of removed.rows) await archiveBookPeople(client, id, actor);
  await client.query(
    `UPDATE crm_address_books SET is_default = true
      WHERE id = (SELECT id FROM crm_address_books WHERE writable AND sync_enabled AND removed_at IS NULL ORDER BY created_at, display_name LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM crm_address_books WHERE is_default AND removed_at IS NULL)`,
  );
}

/** Archive les personnes d'un carnet retiré chez la source, détachées d'iCloud. */
export async function archiveBookPeople(client: PoolClient, bookId: string, actor: Actor): Promise<void> {
  const people = await client.query<{ item_id: string }>(`SELECT item_id FROM crm_people WHERE address_book_id = $1`, [bookId]);
  for (const { item_id } of people.rows) await archiveExternalItem(client, item_id, actor);
  await client.query(
    `UPDATE crm_people SET sync_state = 'local', address_book_id = NULL, href = NULL, uid = NULL, etag = NULL, vcard = NULL
      WHERE address_book_id = $1`,
    [bookId],
  );
}

export const addressBookUpdateSchema = z
  .object({ syncEnabled: z.boolean().optional(), isDefault: z.literal(true).optional() })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

/**
 * Réglages d'un carnet. Couper la synchronisation fige ses personnes (leurs
 * champs de fiche ne se modifient plus dans SYLAS) ; la réactiver oublie le
 * ctag : la lecture suivante compare tout.
 */
export async function updateAddressBook(
  db: Queryable,
  id: string,
  input: z.input<typeof addressBookUpdateSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<AddressBook> {
  const data = addressBookUpdateSchema.parse(input);
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const current = (
      await client.query<{ sync_enabled: boolean; writable: boolean }>(
        `SELECT sync_enabled, writable FROM crm_address_books WHERE id = $1 AND removed_at IS NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!current) throw new AppError("NOT_FOUND");
    if (data.syncEnabled !== undefined && data.syncEnabled !== current.sync_enabled) {
      await client.query(
        `UPDATE crm_address_books SET sync_enabled = $2, ctag = NULL, is_default = CASE WHEN $2 THEN is_default ELSE false END WHERE id = $1`,
        [id, data.syncEnabled],
      );
    }
    if (data.isDefault) {
      if (!current.writable) throw new AppError("INVALID_INPUT", "ce carnet est en lecture seule");
      await client.query(`UPDATE crm_address_books SET is_default = false WHERE is_default AND id <> $1`, [id]);
      await client.query(`UPDATE crm_address_books SET is_default = true, sync_enabled = true WHERE id = $1`, [id]);
    }
    await audit(client, { actor, action: "crm.address_book_updated", target: id, details: { fields: Object.keys(data) }, ...meta });
    return toBook((await client.query<AddressBookRecord>(`${SELECT_BOOK} WHERE b.id = $1`, [id])).rows[0]!);
  });
}
