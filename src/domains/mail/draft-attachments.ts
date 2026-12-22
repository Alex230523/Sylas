import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import type { Actor } from "../../lib/audit/audit";
import { decryptBytes, encryptBytes, type Keyring } from "../../lib/crypto/field-encryption";
import type { MailAttachment } from "./message";

/**
 * Les pièces jointes et les images d'un mail rédigé dans SYLAS (Communication V7, 07B) :
 * - un fichier joint par Alex est gardé chiffré (contexte propre à la ligne) jusqu'à l'envoi, puis effacé ;
 * - une image du texte est une pièce « inline » : elle part dans le mail (Content-ID), jamais par une adresse publique ;
 * - une pièce du mail transféré n'est pas recopiée : la ligne la désigne, le connecteur la relit chez le fournisseur
 *   au moment de l'envoi (pas de doublon) ; une pièce introuvable bloque l'envoi au lieu de disparaître.
 * Les limites dépendent du compte (`attachmentLimits`) et sont vérifiées au dépôt et à l'envoi.
 */
export type DraftAttachment = {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  inline: boolean;
  /** Pièce du mail transféré, relue chez le fournisseur à l'envoi. */
  fromOriginal: boolean;
};

export const attachmentContext = (id: string) => `mail-draft-attachment:${id}:content`;

export const MAX_ATTACHMENTS = 20;
/** Les images qu'un mail peut montrer dans son texte : pas de SVG (un document exécutable), pas de format exotique. */
export const INLINE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export const INLINE_IMAGE_MAX = 5 * 1024 * 1024;
/** Le plus gros fichier qu'une route accepte, toutes voies confondues. */
export const UPLOAD_MAX = 18 * 1024 * 1024;

const MB = 1024 * 1024;
/**
 * Ce que chaque voie d'envoi accepte. Gmail : 25 Mo par message une fois encodé, soit environ 18 Mo de fichiers.
 * Microsoft Graph : 3 Mo par pièce en envoi simple (au-delà, une session d'envoi que SYLAS ne fait pas encore).
 */
export function attachmentLimits(kind: string): { perFile: number; total: number; label: string } {
  if (kind === "outlook-graph") return { perFile: 3 * MB, total: 18 * MB, label: "3 Mo par fichier, 18 Mo en tout (Outlook)" };
  return { perFile: 18 * MB, total: 18 * MB, label: "18 Mo en tout (Gmail)" };
}

export const formatSize = (bytes: number) =>
  bytes >= MB ? `${(bytes / MB).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;

const EXTENSIONS: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  zip: "application/zip",
  ics: "text/calendar",
  vcf: "text/vcard",
  heic: "image/heic",
};

/** Le type d'un fichier : les octets pour les images et le PDF (le type annoncé n'est pas cru), sinon l'extension. */
export function detectType(name: string, bytes: Buffer): string {
  const head = bytes.subarray(0, 12);
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.subarray(0, 4).toString("latin1") === "GIF8") return "image/gif";
  if (head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  const byExt = EXTENSIONS[ext];
  // Une extension d'image que les octets démentent n'est pas une image : on n'affiche jamais un faux type.
  if (byExt?.startsWith("image/") && byExt !== "image/heic") return "application/octet-stream";
  return byExt ?? "application/octet-stream";
}

/** Un nom de fichier sûr : sans chemin, sans caractère de contrôle, borné. */
export function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .trim()
    .slice(0, 200);
  return clean || "piece-jointe";
}

type Row = { id: string; file_name: string; mime_type: string; size_bytes: number; inline: boolean; from_original: boolean };
const toAttachment = (r: Row): DraftAttachment => ({
  id: r.id,
  filename: r.file_name,
  mimeType: r.mime_type,
  size: r.size_bytes,
  inline: r.inline,
  fromOriginal: r.from_original,
});

export async function listDraftAttachments(db: Queryable, draftId: string): Promise<DraftAttachment[]> {
  return (
    await db.query<Row>(
      `SELECT id, file_name, mime_type, size_bytes, inline, source_attachment_id IS NOT NULL AS from_original
         FROM mail_draft_attachments WHERE draft_id = $1 ORDER BY position, created_at`,
      [draftId],
    )
  ).rows.map(toAttachment);
}

async function openDraft(db: Queryable, draftId: string): Promise<{ kind: string }> {
  const row = (
    await db.query<{ status: string; kind: string }>(
      `SELECT d.status, c.kind FROM mail_drafts d
         LEFT JOIN mail_messages m ON m.item_id = d.mail_item_id
         JOIN connectors c ON c.id = coalesce(d.connector_id, m.connector_id)
        WHERE d.id = $1 FOR UPDATE OF d`,
      [draftId],
    )
  ).rows[0];
  if (!row || row.status === "discarded" || row.status === "sent") throw new AppError("NOT_FOUND", "Ce brouillon n'existe plus.");
  if (row.status === "queued") throw new AppError("CONFLICT", "Ce mail est déjà en cours d'envoi.");
  return { kind: row.kind };
}

/** Les pièces d'un brouillon tiennent-elles dans la voie d'envoi de ce compte ? Le message dit laquelle dépasse. */
export function checkLimits(kind: string, attachments: { filename: string; size: number }[]): string | null {
  const limits = attachmentLimits(kind);
  if (attachments.length > MAX_ATTACHMENTS) return `${MAX_ATTACHMENTS} pièces jointes au plus.`;
  const big = attachments.find((a) => a.size > limits.perFile);
  if (big) return `« ${big.filename} » (${formatSize(big.size)}) dépasse la limite de ce compte : ${limits.label}.`;
  const total = attachments.reduce((n, a) => n + a.size, 0);
  if (total > limits.total) return `Les pièces jointes font ${formatSize(total)} : ce compte accepte ${limits.label}.`;
  return null;
}

export const attachInput = z.strictObject({
  draftId: z.uuid(),
  inline: z.boolean().default(false),
  file: z.object({ name: z.string().max(1000), bytes: z.instanceof(Buffer) }),
});

export async function addDraftAttachment(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof attachInput>,
  actor: Actor,
): Promise<DraftAttachment> {
  const data = attachInput.parse(input);
  if (!data.file.bytes.length) throw new AppError("INVALID_INPUT", "Le fichier est vide.");
  const filename = cleanFilename(data.file.name);
  const mimeType = detectType(filename, data.file.bytes);
  if (data.inline) {
    if (!(INLINE_IMAGE_TYPES as readonly string[]).includes(mimeType))
      throw new AppError("INVALID_INPUT", "Une image du texte doit être un PNG, un JPEG, un GIF ou un WebP.");
    if (data.file.bytes.length > INLINE_IMAGE_MAX)
      throw new AppError("INVALID_INPUT", `Une image du texte fait ${formatSize(INLINE_IMAGE_MAX)} au plus.`);
  }
  return withTransaction(db, async (client) => {
    const { kind } = await openDraft(client, data.draftId);
    const existing = await listDraftAttachments(client, data.draftId);
    const problem = checkLimits(kind, [...existing, { filename, size: data.file.bytes.length }]);
    if (problem) throw new AppError("INVALID_INPUT", problem);
    const id = (await client.query<{ id: string }>(`SELECT gen_random_uuid() AS id`)).rows[0]!.id;
    await client.query(
      `INSERT INTO mail_draft_attachments (id, draft_id, position, file_name, mime_type, size_bytes, inline, content)
       VALUES ($1, $2, (SELECT coalesce(max(position) + 1, 0) FROM mail_draft_attachments WHERE draft_id = $2), $3, $4, $5, $6, $7)`,
      [
        id,
        data.draftId,
        filename,
        mimeType,
        data.file.bytes.length,
        data.inline,
        encryptBytes(keyring, data.file.bytes, attachmentContext(id)),
      ],
    );
    await emitEvent(client, { type: "mail.composition_attached", actor, payload: { inline: data.inline } });
    return { id, filename, mimeType, size: data.file.bytes.length, inline: data.inline, fromOriginal: false };
  });
}

export const detachInput = z.strictObject({ draftId: z.uuid(), attachmentId: z.uuid() });

export async function removeDraftAttachment(db: Queryable, input: z.input<typeof detachInput>, actor: Actor): Promise<void> {
  const data = detachInput.parse(input);
  await withTransaction(db, async (client) => {
    await openDraft(client, data.draftId);
    const result = await client.query(`DELETE FROM mail_draft_attachments WHERE id = $1 AND draft_id = $2`, [
      data.attachmentId,
      data.draftId,
    ]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "Cette pièce jointe n'existe plus.");
    await emitEvent(client, { type: "mail.composition_detached", actor, payload: {} });
  });
}

/** Le contenu d'une pièce déposée par Alex (aperçu, téléchargement, envoi) ; null pour une pièce reprise ou inconnue. */
export async function readDraftAttachment(
  db: Queryable,
  keyring: Keyring,
  draftId: string,
  attachmentId: string,
): Promise<{ filename: string; mimeType: string; bytes: Buffer } | null> {
  if (!z.uuid().safeParse(draftId).success || !z.uuid().safeParse(attachmentId).success) return null;
  const row = (
    await db.query<{ file_name: string; mime_type: string; content: Buffer | null }>(
      `SELECT file_name, mime_type, content FROM mail_draft_attachments WHERE id = $1 AND draft_id = $2`,
      [attachmentId, draftId],
    )
  ).rows[0];
  if (!row?.content) return null;
  return { filename: row.file_name, mimeType: row.mime_type, bytes: decryptBytes(keyring, row.content, attachmentContext(attachmentId)) };
}

/** Un transfert reprend les pièces du mail transféré (sauf ses images de corps), par référence. */
export async function referenceOriginalAttachments(db: Queryable, draftId: string, mailItemId: string, attachments: MailAttachment[]) {
  let position = 0;
  for (const a of attachments.filter((x) => !x.inline)) {
    await db.query(
      `INSERT INTO mail_draft_attachments (draft_id, position, file_name, mime_type, size_bytes, source_item_id, source_attachment_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        draftId,
        position++,
        cleanFilename(a.filename),
        a.mimeType || "application/octet-stream",
        Math.max(0, a.size || 0),
        mailItemId,
        a.id,
      ],
    );
  }
}

/** Ce qui part avec le mail : le contenu déchiffré, ou la référence d'une pièce à relire chez le fournisseur. */
export type OutgoingAttachment = {
  id: string;
  filename: string;
  mimeType: string;
  inline: boolean;
  content: Buffer | null;
  source: { providerId: string; attachmentId: string } | null;
};

export async function outgoingAttachments(db: Queryable, keyring: Keyring, draftId: string): Promise<OutgoingAttachment[]> {
  const rows = (
    await db.query<{
      id: string;
      file_name: string;
      mime_type: string;
      inline: boolean;
      content: Buffer | null;
      source_attachment_id: string | null;
      provider_id: string | null;
    }>(
      `SELECT a.id, a.file_name, a.mime_type, a.inline, a.content, a.source_attachment_id, m.provider_id
         FROM mail_draft_attachments a LEFT JOIN mail_messages m ON m.item_id = a.source_item_id
        WHERE a.draft_id = $1 ORDER BY a.position, a.created_at`,
      [draftId],
    )
  ).rows;
  return rows.map((r) => {
    if (r.source_attachment_id && !r.provider_id)
      throw new AppError(
        "NOT_FOUND",
        `La pièce « ${r.file_name} » du mail transféré n'est plus disponible : retire-la ou joins-la toi-même.`,
      );
    return {
      id: r.id,
      filename: r.file_name,
      mimeType: r.mime_type,
      inline: r.inline,
      content: r.content ? decryptBytes(keyring, r.content, attachmentContext(r.id)) : null,
      source: r.source_attachment_id ? { providerId: r.provider_id!, attachmentId: r.source_attachment_id } : null,
    };
  });
}
