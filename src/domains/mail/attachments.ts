import { z } from "zod";
import type { Queryable } from "../../lib/db";
import type { MailAttachment } from "./message";

/**
 * Pièces jointes d'un mail, pour les autres modules (Documents, lot 3) :
 * l'archive locale ne garde que leurs métadonnées ; le contenu se télécharge
 * chez le fournisseur, par le connecteur du compte, à la demande d'Alex.
 */
export type MailAttachmentRef = {
  mailItemId: string;
  connectorId: string;
  /** Identifiant du message chez le fournisseur (Gmail, Microsoft Graph). */
  providerId: string;
  attachment: MailAttachment;
};

export async function getMailAttachment(db: Queryable, mailItemId: string, attachmentId: string): Promise<MailAttachmentRef | undefined> {
  if (!z.uuid().safeParse(mailItemId).success) return undefined;
  const row = (
    await db.query<{ connector_id: string; provider_id: string; attachments: MailAttachment[] }>(
      `SELECT m.connector_id, m.provider_id, m.attachments FROM mail_messages m JOIN items i ON i.id = m.item_id
        WHERE m.item_id = $1 AND i.archived_at IS NULL`,
      [mailItemId],
    )
  ).rows[0];
  const attachment = row?.attachments.find((a) => a.id === attachmentId);
  return row && attachment ? { mailItemId, connectorId: row.connector_id, providerId: row.provider_id, attachment } : undefined;
}
