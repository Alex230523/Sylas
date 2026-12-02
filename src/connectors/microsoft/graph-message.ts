import { htmlToText } from "../../domains/mail/html";
import type { MailAddress, MailAttachment, MailFolder, NormalizedMessage } from "../../domains/mail/message";

/**
 * Traduction d'un message de Microsoft Graph (Outlook.com) vers la forme
 * commune du module Mails. Fichier pur.
 *
 * Le dossier vient du dossier synchronisé (Graph renvoie un identifiant de
 * dossier opaque) ; les identifiants de message sont « immuables » (en-tête
 * Prefer: IdType="ImmutableId") : ils ne changent pas quand le mail est déplacé.
 */
export type GraphRecipient = { emailAddress?: { name?: string | null; address?: string | null } | null };
export type GraphMessage = {
  id: string;
  conversationId?: string | null;
  internetMessageId?: string | null;
  subject?: string | null;
  bodyPreview?: string | null;
  body?: { contentType?: string; content?: string } | null;
  from?: GraphRecipient | null;
  sender?: GraphRecipient | null;
  toRecipients?: GraphRecipient[] | null;
  ccRecipients?: GraphRecipient[] | null;
  replyTo?: GraphRecipient[] | null;
  receivedDateTime?: string | null;
  sentDateTime?: string | null;
  isRead?: boolean | null;
  isDraft?: boolean | null;
  flag?: { flagStatus?: string } | null;
  hasAttachments?: boolean | null;
  inferenceClassification?: string | null;
  internetMessageHeaders?: { name: string; value: string }[] | null;
  attachments?: { id: string; name?: string; contentType?: string; size?: number; isInline?: boolean }[] | null;
  "@removed"?: { reason?: string };
};

/** Dossiers synchronisés : nom connu de Graph → dossier SYLAS. */
export const GRAPH_FOLDERS = { inbox: "inbox", sentitems: "sent", archive: "archive" } as const satisfies Record<string, MailFolder>;
export type GraphFolderName = keyof typeof GRAPH_FOLDERS;

function recipient(value: GraphRecipient | null | undefined): MailAddress | null {
  const address = value?.emailAddress?.address?.trim().toLowerCase();
  if (!address || !address.includes("@")) return null;
  return { name: value?.emailAddress?.name?.trim() || null, address };
}

function recipients(values: GraphRecipient[] | null | undefined): MailAddress[] {
  return (values ?? []).map(recipient).filter((r): r is MailAddress => r !== null);
}

function headerOf(message: GraphMessage, name: string): string | null {
  return message.internetMessageHeaders?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? null;
}

export function parseGraphMessage(message: GraphMessage, folder: MailFolder): NormalizedMessage {
  const isHtml = (message.body?.contentType ?? "").toLowerCase() === "html";
  const content = message.body?.content ?? "";
  const attachments: MailAttachment[] = (message.attachments ?? []).map((a) => ({
    id: a.id,
    filename: a.name || "piece-jointe",
    mimeType: a.contentType || "application/octet-stream",
    size: a.size ?? 0,
    inline: Boolean(a.isInline),
  }));
  const precedence = (headerOf(message, "Precedence") ?? "").toLowerCase();
  const autoSubmitted = (headerOf(message, "Auto-Submitted") ?? "no").toLowerCase();
  const received = message.receivedDateTime ? new Date(message.receivedDateTime) : null;
  const sent = message.sentDateTime ? new Date(message.sentDateTime) : null;
  return {
    providerId: message.id,
    threadId: message.conversationId ?? null,
    messageIdHeader: message.internetMessageId ?? null,
    inReplyTo: headerOf(message, "In-Reply-To"),
    references: headerOf(message, "References"),
    folder: message.isDraft ? "drafts" : folder,
    labels: message.inferenceClassification ? [message.inferenceClassification] : [],
    from: recipient(message.from) ?? recipient(message.sender),
    to: recipients(message.toRecipients),
    cc: recipients(message.ccRecipients),
    replyTo: recipients(message.replyTo),
    subject: message.subject ?? "",
    snippet: message.bodyPreview ?? "",
    bodyText: isHtml ? htmlToText(content) : content,
    bodyHtml: isHtml ? content : null,
    sentAt: sent && !Number.isNaN(sent.getTime()) ? sent : null,
    receivedAt: received && !Number.isNaN(received.getTime()) ? received : (sent ?? new Date(0)),
    isRead: Boolean(message.isRead),
    isStarred: message.flag?.flagStatus === "flagged",
    attachments,
    listUnsubscribe: headerOf(message, "List-Unsubscribe"),
    listId: headerOf(message, "List-Id"),
    isBulk: ["bulk", "list", "junk"].includes(precedence) || (autoSubmitted !== "no" && autoSubmitted !== ""),
    sizeBytes: null,
  };
}
