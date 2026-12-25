import type { Pool, PoolClient } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import type { Logger } from "../../lib/logger";
import { emitEvent } from "../../lib/events/events";
import { notify } from "../../lib/notifications/notifications";
import { syncAddressBookList } from "./address-books";
import { applyRemoteCard, readStoredAddresses, removeLocalCopy } from "./people";
import { readStoredPhotos } from "./photos";
import { ContactsAuthError, type CardWriteResult, type ContactsRemote, type RemoteCard, type RemoteCardRef } from "./remote";
import { contactFingerprint, parseVCard } from "./vcard";

/**
 * Contacts iCloud dans les deux sens (ADR 0023), sur le modèle exact de
 * l'agenda (src/domains/calendar/sync.ts, ADR 0014).
 *
 * LECTURE (`pullContacts`, dans la transaction du runner) : pour chaque carnet
 * synchronisé dont le ctag a changé, comparer (adresse, ETag) à la copie
 * locale, relire ce qui a changé, archiver ce qui a disparu. Une personne qui
 * attend l'envoi d'un changement local n'est pas touchée.
 *
 * ENVOI (`pushContactOutbox`, une transaction par changement) : écrire chez
 * iCloud avec If-Match / If-None-Match. Conflit : la version d'iCloud gagne,
 * le changement de SYLAS est mis de côté, Alex reçoit une notification.
 */
export type SyncCounts = { created: number; updated: number; deleted: number; skipped: number };

const FETCH_BATCH = 50;

export async function reconcileAddressBook(
  client: PoolClient,
  book: { id: string; connectorId: string },
  refs: RemoteCardRef[],
  fetch: (hrefs: string[]) => Promise<RemoteCard[]>,
  actor: Actor,
  options: { logger?: Logger } = {},
): Promise<SyncCounts> {
  const counts: SyncCounts = { created: 0, updated: 0, deleted: 0, skipped: 0 };
  const local = await client.query<{ item_id: string; href: string; etag: string | null; sync_state: string }>(
    `SELECT p.item_id, p.href, p.etag, p.sync_state FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE p.address_book_id = $1 AND (i.archived_at IS NULL OR p.merged_into IS NOT NULL)`,
    [book.id],
  );
  const byHref = new Map(local.rows.map((r) => [r.href, r]));
  const remoteHrefs = new Set(refs.map((r) => r.href));
  const toFetch = refs.filter((ref) => {
    const mine = byHref.get(ref.href);
    if (!mine) return true;
    if (mine.sync_state !== "synced") return false;
    return ref.etag === null || ref.etag !== mine.etag;
  });
  for (let i = 0; i < toFetch.length; i += FETCH_BATCH) {
    const cards = await fetch(toFetch.slice(i, i + FETCH_BATCH).map((r) => r.href));
    for (const card of cards) {
      await client.query("SAVEPOINT contact_card");
      try {
        const outcome = await applyRemoteCard(client, book, card, actor);
        await client.query("RELEASE SAVEPOINT contact_card");
        if (outcome === "created") counts.created++;
        else if (outcome === "updated") counts.updated++;
        else if (outcome === "skipped") counts.skipped++;
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT contact_card");
        counts.skipped++;
        options.logger?.warn("fiche de contact illisible ignorée", { book: book.id, error: (error as Error).message });
      }
    }
  }
  for (const mine of local.rows) {
    if (!remoteHrefs.has(mine.href) && mine.sync_state === "synced") {
      await removeLocalCopy(client, mine.item_id, actor);
      counts.deleted++;
    }
  }
  return counts;
}

/** Lecture complète d'un compte CardDAV (liste des carnets, puis carnets modifiés). */
export async function pullContacts(
  client: PoolClient,
  connectorId: string,
  remote: ContactsRemote,
  options: { actor: Actor; logger?: Logger },
): Promise<SyncCounts> {
  // V7 C9 : rattrapage des adresses des fiches déjà relevées (lecture de la vCard gardée, rien vers iCloud).
  await readStoredAddresses(client);
  await readStoredPhotos(client);
  const books = await remote.listAddressBooks();
  await syncAddressBookList(client, connectorId, books, options.actor);
  const infoByUrl = new Map(books.map((b) => [b.url, b]));
  const local = await client.query<{ id: string; remote_url: string; ctag: string | null }>(
    `SELECT id, remote_url, ctag FROM crm_address_books WHERE connector_id = $1 AND sync_enabled AND removed_at IS NULL`,
    [connectorId],
  );
  const total: SyncCounts = { created: 0, updated: 0, deleted: 0, skipped: 0 };
  for (const book of local.rows) {
    const info = infoByUrl.get(book.remote_url);
    if (!info) continue;
    if (info.ctag && book.ctag === info.ctag) continue;
    const refs = await remote.listCards(book.remote_url);
    const counts = await reconcileAddressBook(
      client,
      { id: book.id, connectorId },
      refs,
      (hrefs) => remote.fetchCards(book.remote_url, hrefs),
      options.actor,
      { logger: options.logger },
    );
    total.created += counts.created;
    total.updated += counts.updated;
    total.deleted += counts.deleted;
    total.skipped += counts.skipped;
    await client.query(`UPDATE crm_address_books SET ctag = $2, last_synced_at = now() WHERE id = $1`, [book.id, info.ctag]);
  }
  return total;
}

// ── Envoi des changements locaux ──────────────────────────────────────────

type OutboxRow = {
  id: string;
  person_item_id: string;
  operation: "create" | "update" | "delete";
  address_book_url: string;
  href: string;
  vcard: string | null;
  base_etag: string | null;
  attempts: number;
};

export type PushOutcome = "pushed" | "conflict" | "retry" | "failed" | "skipped";

/** Au-delà, l'envoi passe « en échec » et attend un « Réessayer » d'Alex (Réglages › Contacts). */
export const MAX_PUSH_ATTEMPTS = 10;

const backoffMinutes = (attempts: number) => Math.min(2 ** Math.max(attempts - 1, 0), 60);

export async function pushContactOutbox(
  pool: Pool,
  connectorId: string,
  getRemote: () => Promise<ContactsRemote>,
  options: { actor: Actor; logger?: Logger; now?: () => Date; maxChanges?: number },
): Promise<Record<PushOutcome, number>> {
  const tally: Record<PushOutcome, number> = { pushed: 0, conflict: 0, retry: 0, failed: 0, skipped: 0 };
  const now = options.now ?? (() => null);
  let remote: ContactsRemote | undefined;
  for (let i = 0; i < (options.maxChanges ?? 200); i++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const row = (
        await client.query<OutboxRow>(
          `SELECT id::text, person_item_id, operation, address_book_url, href, vcard, base_etag, attempts FROM crm_contact_outbox
            WHERE connector_id = $1 AND status = 'pending' AND next_attempt_at <= coalesce($2::timestamptz, now())
            ORDER BY crm_contact_outbox.id LIMIT 1 FOR UPDATE SKIP LOCKED`,
          [connectorId, now()],
        )
      ).rows[0];
      if (!row) {
        await client.query("COMMIT");
        break;
      }
      try {
        remote ??= await getRemote();
      } catch (error) {
        await recordAttempt(client, row, error, options, now());
        await client.query("COMMIT");
        if (error instanceof ContactsAuthError) throw error;
        tally.retry++;
        break;
      }
      const outcome = await pushOne(client, remote, row, options, now());
      await client.query("COMMIT");
      tally[outcome]++;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  return tally;
}

async function finish(client: PoolClient, row: OutboxRow, status: "done" | "conflict", error: string | null = null) {
  await client.query(`UPDATE crm_contact_outbox SET status = $2, processed_at = now(), last_error = $3 WHERE id = $1`, [
    row.id,
    status,
    error,
  ]);
}

async function recordAttempt(
  client: PoolClient,
  row: OutboxRow,
  error: unknown,
  options: { actor: Actor; logger?: Logger },
  now: Date | null,
): Promise<PushOutcome> {
  const attempts = row.attempts + 1;
  const message = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 300);
  const auth = error instanceof ContactsAuthError;
  const failed = attempts >= MAX_PUSH_ATTEMPTS && !auth;
  await client.query(
    `UPDATE crm_contact_outbox
        SET attempts = $2, last_error = $3, status = $5, next_attempt_at = coalesce($6::timestamptz, now()) + make_interval(mins => $4)
      WHERE id = $1`,
    [row.id, attempts, message, backoffMinutes(attempts), failed ? "failed" : "pending", now],
  );
  options.logger?.warn("envoi de contact en échec", { outbox: row.id, attempts, error: message });
  if (!failed) return "retry";
  await emitEvent(client, {
    type: "crm.contact_change_failed",
    actor: options.actor,
    itemId: row.person_item_id,
    payload: { operation: row.operation, attempts },
  });
  await notify(client, {
    level: "warning",
    title: "Contacts : un changement n'a pas pu être envoyé",
    body: `Après ${attempts} essais, iCloud n'a pas accepté le changement (${message}). Réessaie depuis Réglages › Contacts.`,
    href: "/reglages/contacts",
    itemId: row.person_item_id,
    source: "crm",
    dedupeKey: `contact-failed:${row.id}`,
  });
  return "failed";
}

async function conflict(
  client: PoolClient,
  row: OutboxRow,
  name: string,
  reason: "modified_remotely" | "deleted_remotely" | "read_only",
  actor: Actor,
) {
  await finish(client, row, "conflict", reason);
  await emitEvent(client, {
    type: "crm.contact_change_conflicted",
    actor,
    itemId: row.person_item_id,
    payload: { operation: row.operation, reason },
  });
  const what = row.operation === "create" ? "La création" : row.operation === "update" ? "La modification" : "La suppression";
  const why =
    reason === "modified_remotely"
      ? "la fiche a été modifiée sur l'iPhone entre-temps ; la version d'iCloud est gardée."
      : reason === "deleted_remotely"
        ? "la fiche a été supprimée dans iCloud entre-temps."
        : "ce carnet est en lecture seule chez iCloud ; il est désormais marqué ainsi dans SYLAS.";
  await notify(client, {
    level: "warning",
    title: `Contacts : changement non appliqué (« ${name.slice(0, 80)} »)`,
    body: `${what} faite dans SYLAS n'a pas été envoyée : ${why}`,
    href: reason === "deleted_remotely" ? "/contacts" : `/contacts/${row.person_item_id}`,
    itemId: row.person_item_id,
    source: "crm",
    dedupeKey: `contact-conflict:${row.id}`,
  });
}

async function pushOne(
  client: PoolClient,
  remote: ContactsRemote,
  row: OutboxRow,
  options: { actor: Actor; logger?: Logger },
  now: Date | null,
): Promise<PushOutcome> {
  const actor = options.actor;
  const target = (
    await client.query<{ title: string; address_book_id: string | null; connector_id: string | null }>(
      `SELECT i.title, p.address_book_id, b.connector_id
         FROM crm_people p JOIN items i ON i.id = p.item_id LEFT JOIN crm_address_books b ON b.id = p.address_book_id
        WHERE p.item_id = $1 FOR UPDATE OF p`,
      [row.person_item_id],
    )
  ).rows[0];
  if (!target?.address_book_id || !target.connector_id) {
    await finish(client, row, "done", "personne détachée d'iCloud");
    return "skipped";
  }
  const book = { id: target.address_book_id, connectorId: target.connector_id };

  let result: CardWriteResult;
  try {
    result =
      row.operation === "create"
        ? await remote.createCard(row.address_book_url, row.href, row.vcard!)
        : row.operation === "update"
          ? await remote.updateCard(row.href, row.vcard!, row.base_etag)
          : await remote.deleteCard(row.href, row.base_etag);
  } catch (error) {
    const outcome = await recordAttempt(client, row, error, options, now);
    if (error instanceof ContactsAuthError) throw error;
    return outcome;
  }

  const fetchCurrent = async (): Promise<RemoteCard | null> => (await remote.fetchCards(row.address_book_url, [row.href]))[0] ?? null;
  const pushed = async () => {
    await finish(client, row, "done");
    await emitEvent(client, {
      type: "crm.contact_change_pushed",
      actor,
      itemId: row.person_item_id,
      payload: { operation: row.operation },
    });
    return "pushed" as const;
  };

  if (result.status === "ok") {
    if (row.operation === "delete") {
      await removeLocalCopy(client, row.person_item_id, actor);
      return pushed();
    }
    if (result.etag) {
      await client.query(`UPDATE crm_people SET etag = $2, sync_state = 'synced' WHERE item_id = $1`, [row.person_item_id, result.etag]);
    } else {
      // Pas d'ETag dans la réponse (iCloud le fait parfois) : on relit la fiche telle qu'enregistrée.
      const current = await fetchCurrent();
      if (current) await applyRemoteCard(client, book, current, actor);
      else await client.query(`UPDATE crm_people SET sync_state = 'synced' WHERE item_id = $1`, [row.person_item_id]);
    }
    return pushed();
  }

  if (result.status === "forbidden") {
    await client.query(`UPDATE crm_address_books SET writable = false, is_default = false WHERE id = $1`, [book.id]);
    const current = row.operation === "create" ? null : await fetchCurrent();
    if (current) await applyRemoteCard(client, book, current, actor);
    else await removeLocalCopy(client, row.person_item_id, actor);
    await conflict(client, row, target.title, "read_only", actor);
    return "conflict";
  }

  const current = await fetchCurrent();
  if (result.status === "missing" || !current) {
    await removeLocalCopy(client, row.person_item_id, actor);
    if (row.operation === "delete") return pushed();
    await conflict(client, row, target.title, "deleted_remotely", actor);
    return "conflict";
  }

  // 412 : la fiche existe et n'est pas (ou plus) dans la version attendue.
  const sameUid = parseVCard(current.vcard).uid === parseVCard(row.vcard ?? current.vcard).uid;
  if (row.operation !== "delete" && sameUid && contactFingerprint(current.vcard) === contactFingerprint(row.vcard!)) {
    // Notre écriture était déjà passée (réponse perdue) : rien de perdu.
    await applyRemoteCard(client, book, current, actor);
    return pushed();
  }
  if (row.operation === "create" && sameUid) {
    // Notre création était passée avec un contenu plus ancien : la dernière version passe par-dessus la nôtre.
    let second: CardWriteResult;
    try {
      second = await remote.updateCard(row.href, row.vcard!, current.etag);
    } catch (error) {
      const outcome = await recordAttempt(client, row, error, options, now);
      if (error instanceof ContactsAuthError) throw error;
      return outcome;
    }
    if (second.status === "ok") {
      const fresh = second.etag ? null : await fetchCurrent();
      if (fresh) await applyRemoteCard(client, book, fresh, actor);
      else
        await client.query(`UPDATE crm_people SET etag = $2, sync_state = 'synced' WHERE item_id = $1`, [row.person_item_id, second.etag]);
      return pushed();
    }
  }
  await applyRemoteCard(client, book, current, actor);
  await conflict(client, row, target.title, "modified_remotely", actor);
  return "conflict";
}
