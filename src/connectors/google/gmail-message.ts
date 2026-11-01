import { decodeEncodedWords, parseAddressList } from "../../domains/mail/addresses";
import { htmlToText } from "../../domains/mail/html";
import type { MailAttachment, MailFolder, NormalizedMessage } from "../../domains/mail/message";

/**
 * Traduction d'un message de l'API Gmail (format « full ») vers la forme
 * commune du module Mails. Fichier pur, testé avec des messages fictifs.
 *
 * Dossiers : Gmail range par libellés ; un message sans INBOX, SENT, DRAFT,
 * SPAM ni TRASH est « archivé » (Tous les messages).
 */
export type GmailHeader = { name: string; value: string };
export type GmailPart = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
};
export type GmailMessage = {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  historyId?: string;
  internalDate?: string;
  sizeEstimate?: number;
  payload?: GmailPart;
};

export function folderFromLabels(labels: readonly string[]): MailFolder {
  if (labels.includes("TRASH")) return "trash";
  if (labels.includes("SPAM")) return "spam";
  if (labels.includes("DRAFT")) return "drafts";
  if (labels.includes("INBOX")) return "inbox";
  if (labels.includes("SENT")) return "sent";
  return "archive";
}

function header(headers: GmailHeader[] | undefined, name: string): string | null {
  const found = headers?.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return found ? found.value : null;
}

function charsetOf(part: GmailPart): string {
  const contentType = header(part.headers, "Content-Type") ?? "";
  return /charset="?([^";\s]+)"?/i.exec(contentType)?.[1]?.toLowerCase() ?? "utf-8";
}

function decodeBody(part: GmailPart): string {
  const data = part.body?.data;
  if (!data) return "";
  const bytes = Buffer.from(data, "base64url");
  try {
    return new TextDecoder(charsetOf(part), { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function walk(part: GmailPart, visit: (part: GmailPart) => void): void {
  visit(part);
  for (const child of part.parts ?? []) walk(child, visit);
}

export function parseGmailMessage(message: GmailMessage): NormalizedMessage {
  const payload = message.payload ?? {};
  const headers = payload.headers ?? [];
  const labels = message.labelIds ?? [];
  let text: string | null = null;
  let html: string | null = null;
  const attachments: MailAttachment[] = [];
  walk(payload, (part) => {
    const disposition = header(part.headers, "Content-Disposition") ?? "";
    const isAttachment = Boolean(part.filename) || /attachment/i.test(disposition);
    if (isAttachment && part.body?.attachmentId) {
      attachments.push({
        id: part.body.attachmentId,
        filename: decodeEncodedWords(part.filename || "piece-jointe"),
        mimeType: part.mimeType ?? "application/octet-stream",
        size: part.body.size ?? 0,
        inline: /inline/i.test(disposition) || Boolean(header(part.headers, "Content-ID")),
      });
      return;
    }
    if (isAttachment) return;
    if (part.mimeType === "text/plain" && text === null) text = decodeBody(part);
    else if (part.mimeType === "text/html" && html === null) html = decodeBody(part);
  });
  const dateHeader = header(headers, "Date");
  const sentAt = dateHeader ? new Date(dateHeader) : null;
  const precedence = (header(headers, "Precedence") ?? "").toLowerCase();
  const autoSubmitted = (header(headers, "Auto-Submitted") ?? "no").toLowerCase();
  const htmlBody = html as string | null;
  const textBody = text as string | null;
  return {
    providerId: message.id,
    threadId: message.threadId ?? null,
    messageIdHeader: header(headers, "Message-ID") ?? header(headers, "Message-Id"),
    inReplyTo: header(headers, "In-Reply-To"),
    references: header(headers, "References"),
    folder: folderFromLabels(labels),
    labels,
    from: parseAddressList(header(headers, "From"))[0] ?? null,
    to: parseAddressList(header(headers, "To")),
    cc: parseAddressList(header(headers, "Cc")),
    replyTo: parseAddressList(header(headers, "Reply-To")),
    subject: decodeEncodedWords(header(headers, "Subject") ?? ""),
    snippet: decodeEntities(message.snippet ?? ""),
    bodyText: textBody ?? (htmlBody !== null ? htmlToText(htmlBody) : null),
    bodyHtml: htmlBody,
    sentAt: sentAt && !Number.isNaN(sentAt.getTime()) ? sentAt : null,
    receivedAt: message.internalDate ? new Date(Number(message.internalDate)) : (sentAt ?? new Date(0)),
    isRead: !labels.includes("UNREAD"),
    isStarred: labels.includes("STARRED"),
    attachments,
    listUnsubscribe: header(headers, "List-Unsubscribe"),
    listId: header(headers, "List-Id"),
    isBulk: ["bulk", "list", "junk"].includes(precedence) || (autoSubmitted !== "no" && autoSubmitted !== ""),
    sizeBytes: message.sizeEstimate ?? null,
  };
}

/** L'extrait renvoyé par Gmail contient des entités HTML (&#39;, &amp;…). */
function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
