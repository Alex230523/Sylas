/**
 * Forme commune d'un mail, quel que soit le fournisseur (Gmail, Microsoft
 * Graph) : les connecteurs traduisent leur format vers celle-ci, le module
 * Mails ne connaît qu'elle. Fichier pur.
 */
export const MAIL_FOLDERS = ["inbox", "sent", "archive", "drafts", "spam", "trash", "other"] as const;
export type MailFolder = (typeof MAIL_FOLDERS)[number];

export const MAIL_TYPES = ["action", "info", "facture", "billet", "commande", "newsletter"] as const;
export type MailType = (typeof MAIL_TYPES)[number];

export const MAIL_TYPE_LABELS: Record<MailType, string> = {
  action: "À faire",
  info: "Info",
  facture: "Facture",
  billet: "Billet",
  commande: "Commande",
  newsletter: "Newsletter",
};

export const URGENCY_LABELS = ["", "basse", "normale", "haute", "critique"] as const;

export type MailAddress = { name: string | null; address: string };

export type MailAttachment = { id: string; filename: string; mimeType: string; size: number; inline: boolean };

export type NormalizedMessage = {
  providerId: string;
  threadId: string | null;
  messageIdHeader: string | null;
  inReplyTo: string | null;
  references: string | null;
  folder: MailFolder;
  labels: string[];
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  replyTo: MailAddress[];
  subject: string;
  snippet: string;
  bodyText: string | null;
  bodyHtml: string | null;
  sentAt: Date | null;
  receivedAt: Date;
  isRead: boolean;
  isStarred: boolean;
  attachments: MailAttachment[];
  listUnsubscribe: string | null;
  listId: string | null;
  /** « Precedence: bulk », « Auto-Submitted » … : envoi automatique ou en masse. */
  isBulk: boolean;
  sizeBytes: number | null;
};

/** Limites de l'archive locale : un mail démesuré est coupé, jamais refusé. */
export const MAX_BODY_TEXT = 200_000;
export const MAX_BODY_HTML = 500_000;

export function clampBodies(message: NormalizedMessage): NormalizedMessage {
  return {
    ...message,
    subject: message.subject.slice(0, 1000),
    snippet: message.snippet.slice(0, 500),
    bodyText: message.bodyText === null ? null : message.bodyText.slice(0, MAX_BODY_TEXT),
    bodyHtml: message.bodyHtml === null || message.bodyHtml.length > MAX_BODY_HTML ? null : message.bodyHtml,
  };
}

/** Titre de l'élément « mail » : le sujet, ou « (sans objet) ». */
export function mailTitle(subject: string): string {
  const clean = subject.replace(/\s+/g, " ").trim();
  return (clean || "(sans objet)").slice(0, 500);
}

/** Libellé d'un expéditeur : son nom, sinon son adresse. */
export function senderLabel(from: MailAddress | null): string {
  if (!from) return "Expéditeur inconnu";
  return from.name?.trim() || from.address;
}
