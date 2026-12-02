import type { Queryable } from "../../lib/db";
import type { MailFolder } from "./message";

/**
 * Qui écrit à qui : fonction publique du module Mails pour les autres
 * modules (lot 3 : historique des échanges du CRM). Seulement des adresses,
 * jamais un sujet ni un corps.
 *
 * Lecture par pages (date de réception, identifiant) : la reconstruction de
 * l'historique parcourt toute l'archive sans la charger d'un coup.
 */
export type MailParticipants = {
  mailItemId: string;
  folder: MailFolder;
  at: Date;
  /** Expéditeur, en minuscules. */
  from: string | null;
  /** Destinataires (À et Cc), en minuscules. */
  recipients: string[];
};

export async function listMailParticipants(
  db: Queryable,
  options: { since?: Date | null; after?: { at: Date; id: string } | null; limit?: number } = {},
): Promise<MailParticipants[]> {
  const rows = await db.query<{
    item_id: string;
    folder: MailFolder;
    received_at: Date;
    from_address: string | null;
    recipients: string[];
  }>(
    `SELECT m.item_id, m.folder, m.received_at, lower(m.from_address) AS from_address,
            coalesce((SELECT array_agg(DISTINCT lower(a->>'address')) FROM jsonb_array_elements(m.to_addresses || m.cc_addresses) a
                       WHERE a->>'address' IS NOT NULL), '{}') AS recipients
       FROM mail_messages m JOIN items i ON i.id = m.item_id
      WHERE i.archived_at IS NULL AND m.folder NOT IN ('spam', 'trash', 'drafts')
        AND ($1::timestamptz IS NULL OR m.received_at >= $1)
        AND ($2::timestamptz IS NULL OR (m.received_at, m.item_id) > ($2::timestamptz, $3::uuid))
      ORDER BY m.received_at, m.item_id
      LIMIT $4`,
    [options.since ?? null, options.after?.at ?? null, options.after?.id ?? null, Math.min(Math.max(options.limit ?? 2000, 1), 5000)],
  );
  return rows.rows.map((r) => ({
    mailItemId: r.item_id,
    folder: r.folder,
    at: r.received_at,
    from: r.from_address,
    recipients: r.recipients,
  }));
}

/** Adresses d'Alex (ses boîtes branchées) : sa propre fiche de contact ne compte pas comme un échange. */
export async function ownMailAddresses(db: Queryable): Promise<string[]> {
  const rows = await db.query<{ address: string }>(
    `SELECT lower(config->>'address') AS address FROM connectors WHERE kind IN ('gmail', 'outlook-graph') AND config ? 'address'`,
  );
  return rows.rows.map((r) => r.address);
}
