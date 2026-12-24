import { z } from "zod";
import type { PoolClient, Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createItem } from "../../lib/items/items";
import { isBlockedSender } from "./blocked";
import { dismissImportant } from "./important";
import { applyIncomingRules, ruledContext } from "./rules";
import { clampBodies, mailTitle, type MailFolder, type NormalizedMessage } from "./message";

/**
 * Archive locale des mails : rangement de ce que les connecteurs (Gmail,
 * Outlook) rapportent, dans la transaction de leur synchronisation.
 *
 * Un nouveau mail crée : un élément « mail » (sujet, contexte du compte), sa
 * ligne mail_messages, et sa ligne de tri — « en attente » s'il est récent et
 * dans la boîte de réception, « ignoré » sinon (on ne fait pas trier dix ans
 * d'archives par l'IA). L'événement mail.received réveille le tri.
 */
export const mailAccountConfigSchema = z.object({
  provider: z.enum(["google", "microsoft"]),
  address: z.email(),
  /** Profondeur de l'archive au premier import (mois) ; null = tout l'historique. */
  archiveSinceMonths: z.number().int().min(1).max(600).nullable().default(24),
  /** Tri par l'IA des nouveaux mails de ce compte. */
  triage: z.boolean().default(true),
  /** Les mails reçus avant cette date ne passent pas par l'IA (premier import). */
  triageFrom: z.iso.datetime(),
});
export type MailAccountConfig = z.infer<typeof mailAccountConfigSchema>;

export type ApplyContext = {
  connectorId: string;
  contextId: string | null;
  actor: Actor;
  triageEnabled: boolean;
  triageFrom: Date;
};

export type ApplyOutcome = "created" | "updated" | "unchanged";

/**
 * Une marque ou un dossier changés dans SYLAS et pas encore confirmés chez le fournisseur gardent leur valeur
 * locale (archivage, corbeille et restauration compris, pendant les 20 secondes d'annulation) : une relève
 * faite entre-temps, qui rapporte l'ancien état, ne la fait pas régresser (V7 M7). Fragment SQL constant.
 */
const KEEP_PENDING = (column: string, remote: string, operations: string) =>
  `CASE WHEN EXISTS (SELECT 1 FROM mail_outbox o WHERE o.mail_item_id = mail_messages.item_id AND o.status = 'pending'
                     AND o.operation IN (${operations})) THEN ${column} ELSE ${remote} END`;

export async function applyRemoteMessage(client: PoolClient, ctx: ApplyContext, raw: NormalizedMessage): Promise<ApplyOutcome> {
  const message = clampBodies(raw);
  const existing = (
    await client.query<{ item_id: string; folder: MailFolder; labels: string[]; is_read: boolean; is_starred: boolean; removed: boolean }>(
      `SELECT item_id, folder, labels, is_read, is_starred, removed_remotely_at IS NOT NULL AS removed
         FROM mail_messages WHERE connector_id = $1 AND provider_id = $2 FOR UPDATE`,
      [ctx.connectorId, message.providerId],
    )
  ).rows[0];

  if (existing) {
    const same =
      existing.folder === message.folder &&
      existing.is_read === message.isRead &&
      existing.is_starred === message.isStarred &&
      !existing.removed &&
      JSON.stringify(existing.labels) === JSON.stringify(message.labels);
    if (same) return "unchanged";
    await client.query(
      `UPDATE mail_messages SET folder = ${KEEP_PENDING("folder", "$2", "'archive', 'trash', 'untrash', 'spam', 'unspam'")}, labels = $3,
              is_read = ${KEEP_PENDING("is_read", "$4", "'mark_read', 'mark_unread'")},
              is_starred = ${KEEP_PENDING("is_starred", "$5", "'star', 'unstar'")}, removed_remotely_at = NULL, synced_at = now()
        WHERE item_id = $1`,
      [existing.item_id, message.folder, message.labels, message.isRead, message.isStarred],
    );
    if (existing.is_starred && !message.isStarred) await starRemoved(client, existing.item_id);
    return "updated";
  }

  // Un expéditeur relié à une casquette (Réglages › Mails) passe devant la casquette du compte.
  const threadKey = message.threadId ?? message.providerId;
  const linkedContext = await ruledContext(client, { connectorId: ctx.connectorId, threadKey, address: message.from?.address ?? null });
  // Expéditeur bloqué par Alex : rangé dans les Indésirables dès l'arrivée, ici puis chez le fournisseur.
  const blocked = message.folder === "inbox" && (await isBlockedSender(client, message.from?.address ?? null, message.receivedAt));
  if (blocked) message.folder = "spam";
  const item = await createItem(
    client,
    {
      kind: "mail",
      title: mailTitle(message.subject),
      summary: message.snippet.trim() || null,
      contextId: linkedContext ?? ctx.contextId,
      source: ctx.connectorId,
      externalId: message.providerId,
      occurredAt: message.receivedAt,
    },
    ctx.actor,
  );
  await client.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, message_id_header, in_reply_to, references_header,
       folder, labels, from_address, from_name, to_addresses, cc_addresses, reply_to, subject, snippet, body_text, body_html,
       sent_at, received_at, is_read, is_starred, attachments, list_unsubscribe, list_id, is_bulk, size_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)`,
    [
      item.id,
      ctx.connectorId,
      message.providerId,
      message.threadId,
      message.messageIdHeader,
      message.inReplyTo,
      message.references,
      message.folder,
      message.labels,
      message.from?.address ?? null,
      message.from?.name ?? null,
      JSON.stringify(message.to),
      JSON.stringify(message.cc),
      JSON.stringify(message.replyTo),
      message.subject,
      message.snippet,
      message.bodyText,
      message.bodyHtml,
      message.sentAt,
      message.receivedAt,
      message.isRead,
      message.isStarred,
      JSON.stringify(message.attachments),
      message.listUnsubscribe,
      message.listId,
      message.isBulk,
      message.sizeBytes,
    ],
  );
  await applyIncomingRules(client, { itemId: item.id, connectorId: ctx.connectorId, threadKey, address: message.from?.address ?? null });
  if (blocked)
    await client.query(
      `INSERT INTO mail_outbox (connector_id, operation, mail_item_id, previous_folder) VALUES ($1, 'spam', $2, 'inbox')
       ON CONFLICT (mail_item_id, operation) WHERE status = 'pending' AND operation <> 'send' DO NOTHING`,
      [ctx.connectorId, item.id],
    );
  const skipReason = blocked
    ? "expéditeur bloqué"
    : message.folder !== "inbox"
      ? "hors de la boîte de réception"
      : !ctx.triageEnabled
        ? "tri par l'IA coupé pour ce compte"
        : message.receivedAt < ctx.triageFrom
          ? "reçu avant la connexion du compte"
          : null;
  await client.query(`INSERT INTO mail_triage (item_id, status, skip_reason) VALUES ($1, $2, $3)`, [
    item.id,
    skipReason ? "skipped" : "pending",
    skipReason,
  ]);
  await emitEvent(client, {
    type: "mail.received",
    actor: ctx.actor,
    itemId: item.id,
    payload: { connectorId: ctx.connectorId, folder: message.folder },
  });
  return "created";
}

/** Message supprimé chez le fournisseur : il reste dans l'archive de SYLAS, marqué comme tel. */
export async function markRemovedRemotely(client: Queryable, connectorId: string, providerId: string): Promise<boolean> {
  const result = await client.query(
    `UPDATE mail_messages SET removed_remotely_at = now(), synced_at = now()
      WHERE connector_id = $1 AND provider_id = $2 AND removed_remotely_at IS NULL`,
    [connectorId, providerId],
  );
  return (result.rowCount ?? 0) > 0;
}

/** Une étoile retirée sur le téléphone ou dans Gmail vaut un refus, sauf si une étoile posée ici attend encore de partir. */
async function starRemoved(client: Queryable, itemId: string): Promise<void> {
  const still = await client.query(`SELECT 1 FROM mail_messages WHERE item_id = $1 AND is_starred`, [itemId]);
  if (!still.rowCount) await dismissImportant(client, [itemId]);
}

/** Libellés ou dossier changés chez le fournisseur (lu, archivé, étoilé…). */
export async function updateRemoteFlags(
  client: Queryable,
  connectorId: string,
  providerId: string,
  flags: { folder: MailFolder; labels: string[]; isRead: boolean; isStarred: boolean },
): Promise<boolean> {
  const before = (
    await client.query<{ item_id: string }>(
      `SELECT item_id FROM mail_messages WHERE connector_id = $1 AND provider_id = $2 AND is_starred`,
      [connectorId, providerId],
    )
  ).rows[0];
  const result = await client.query(
    `UPDATE mail_messages SET folder = ${KEEP_PENDING("folder", "$3::text", "'archive', 'trash', 'untrash', 'spam', 'unspam'")}, labels = $4,
            is_read = ${KEEP_PENDING("is_read", "$5::boolean", "'mark_read', 'mark_unread'")},
            is_starred = ${KEEP_PENDING("is_starred", "$6::boolean", "'star', 'unstar'")}, synced_at = now()
      WHERE connector_id = $1 AND provider_id = $2
        AND (folder, labels, is_read, is_starred) IS DISTINCT FROM ($3::text, $4::text[], $5::boolean, $6::boolean)`,
    [connectorId, providerId, flags.folder, flags.labels, flags.isRead, flags.isStarred],
  );
  if (before && !flags.isStarred) await starRemoved(client, before.item_id);
  return (result.rowCount ?? 0) > 0;
}

/** Le message est-il déjà dans l'archive ? (évite de le retélécharger). */
export async function knownProviderIds(client: Queryable, connectorId: string, providerIds: string[]): Promise<Set<string>> {
  if (!providerIds.length) return new Set();
  const rows = await client.query<{ provider_id: string }>(
    `SELECT provider_id FROM mail_messages WHERE connector_id = $1 AND provider_id = ANY($2::text[])`,
    [connectorId, providerIds],
  );
  return new Set(rows.rows.map((r) => r.provider_id));
}
