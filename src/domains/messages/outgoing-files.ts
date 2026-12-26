import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptBytes, decryptField, encryptBytes, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { sniffMedia, tabOf } from "./media-format";

/**
 * La photo ou le fichier joint à une réponse (Communication V7, MSG9, étape 18B). Une pièce par message, comme Beeper
 * l'accepte. Elle appartient au brouillon d'une conversation et n'en change jamais ; à l'envoi elle suit la file, et ses
 * octets s'effacent dès que l'envoi est confirmé, ou après quelques jours.
 */
export const OUT_FILE_MAX = 20 * 1024 * 1024;
export const OUT_FILE_KEEP_DAYS = 7;

export type OutFile = {
  id: string;
  name: string;
  mime: string | null;
  size: number;
  cleaned: boolean;
  /** Les octets sont encore là : l'aperçu et un nouvel essai sont possibles. */
  kept: boolean;
};
type Row = { id: string; name_encrypted: string; mime: string | null; size: number; cleaned: boolean; kept: boolean };

const COLUMNS = "id, name_encrypted, mime, size, cleaned, content IS NOT NULL AS kept";
const contextOf = (id: string) => `message-out-file:${id}`;
const toFile = (keys: Keyring, r: Row): OutFile => ({
  id: r.id,
  name: decryptField(keys, r.name_encrypted, `${contextOf(r.id)}/nom`),
  mime: r.mime,
  size: r.size,
  cleaned: r.cleaned,
  kept: r.kept,
});

/** Un nom simple : ni chemin, ni caractère de contrôle, ni caractère qui en inverse la lecture. */
export function outFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base
    .replace(/[\p{Cc}\p{Cf}"]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...clean];
  if (chars.length <= 120) return clean.replace(/^\.+/, "") || "fichier";
  const extension = /\.[A-Za-z0-9]{1,10}$/.exec(clean)?.[0] ?? "";
  return chars.slice(0, 120 - extension.length).join("") + extension;
}

const mimeOf = (bytes: Buffer): string | null =>
  sniffMedia(bytes, "")?.mime ?? (bytes.subarray(0, 5).toString("latin1") === "%PDF-" ? "application/pdf" : null);

export const attachInput = z.strictObject({
  conversationKey: z.string().regex(/^thread\/[0-9a-f-]{36}$/, "Cette conversation ne prend pas de fichier."),
  subThread: z.string().max(120).default(""),
  cleaned: z.boolean().default(false),
  file: z.object({ name: z.string().max(1000), bytes: z.instanceof(Buffer) }),
});

/** Joint une pièce au brouillon de cette conversation ; une pièce déjà jointe est remplacée. */
export async function attachOutFile(db: Queryable, keys: Keyring, input: z.input<typeof attachInput>, actor: Actor): Promise<OutFile> {
  const data = attachInput.parse(input);
  const { bytes } = data.file;
  if (!bytes.length) throw new AppError("INVALID_INPUT", "Ce fichier est vide.");
  if (bytes.length > OUT_FILE_MAX) throw new AppError("TOO_LARGE", "Ce fichier dépasse 20 Mo.");
  const threadId = data.conversationKey.slice("thread/".length);
  return withTransaction(db, async (client) => {
    // Le fil est verrouillé : deux dépôts en même temps se suivent, le dernier reste.
    const thread = (
      await client.query<{ source: string; excluded: boolean }>(
        `SELECT a.source, t.excluded_at IS NOT NULL AS excluded FROM message_threads t JOIN message_accounts a ON a.id = t.account_id
          WHERE t.id = $1 FOR UPDATE OF t`,
        [threadId],
      )
    ).rows[0];
    if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    if (thread.source !== "beeper" || thread.excluded)
      throw new AppError("FORBIDDEN", "SYLAS ne peut pas envoyer de fichier dans cette conversation.");
    await client.query(`DELETE FROM message_out_files WHERE thread_id = $1 AND sub_thread = $2 AND send_id IS NULL`, [
      threadId,
      data.subThread,
    ]);
    const id = randomUUID();
    const row = (
      await client.query<Row>(
        `INSERT INTO message_out_files (id, thread_id, sub_thread, name_encrypted, mime, size, cleaned, content)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
        [
          id,
          threadId,
          data.subThread,
          encryptField(keys, outFileName(data.file.name), `${contextOf(id)}/nom`),
          mimeOf(bytes),
          bytes.length,
          data.cleaned,
          encryptBytes(keys, bytes, contextOf(id)),
        ],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "messages.draft_changed", actor, payload: { action: "attached" } });
    return toFile(keys, row);
  });
}

export const detachInput = z.strictObject({ id: z.uuid() });

/** Retire la pièce d'un brouillon ; une pièce déjà partie dans la file ne se retire pas d'ici. */
export async function detachOutFile(db: Queryable, input: z.infer<typeof detachInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM message_out_files WHERE id = $1 AND send_id IS NULL`, [input.id]);
    if (removed.rowCount) await emitEvent(client, { type: "messages.draft_changed", actor, payload: { action: "detached" } });
    return { removed: Boolean(removed.rowCount) };
  });
}

export async function draftFile(db: Queryable, keys: Keyring, threadId: string, subThread: string): Promise<OutFile | null> {
  const row = (
    await db.query<Row>(`SELECT ${COLUMNS} FROM message_out_files WHERE thread_id = $1 AND sub_thread = $2 AND send_id IS NULL`, [
      threadId,
      subThread,
    ])
  ).rows[0];
  return row ? toFile(keys, row) : null;
}

export async function sendFile(db: Queryable, keys: Keyring, sendId: string): Promise<OutFile | null> {
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM message_out_files WHERE send_id = $1`, [sendId])).rows[0];
  return row ? toFile(keys, row) : null;
}

export async function dropDraftFile(db: Queryable, threadId: string, subThread: string): Promise<boolean> {
  const removed = await db.query(`DELETE FROM message_out_files WHERE thread_id = $1 AND sub_thread = $2 AND send_id IS NULL`, [
    threadId,
    subThread,
  ]);
  return Boolean(removed.rowCount);
}

/** La pièce quitte le brouillon pour CET envoi, seulement si elle est bien de cette conversation. */
export async function takeDraftFile(db: Queryable, fileId: string, sendId: string, threadId: string, subThread: string) {
  const taken = await db.query(
    `UPDATE message_out_files SET send_id = $2
      WHERE id = $1 AND send_id IS NULL AND thread_id = $3 AND sub_thread = $4 AND content IS NOT NULL`,
    [fileId, sendId, threadId, subThread],
  );
  if (!taken.rowCount) throw new AppError("CONFLICT", "Le fichier joint a changé : recharge la conversation.");
}

/** Un envoi repris : sa pièce revient au brouillon, sans jamais en écraser une autre. */
export async function returnFileToDraft(db: Queryable, sendId: string, threadId: string, subThread: string) {
  const row = (await db.query<{ kept: boolean }>(`SELECT content IS NOT NULL AS kept FROM message_out_files WHERE send_id = $1`, [sendId]))
    .rows[0];
  if (!row?.kept) return;
  const other = await db.query(`SELECT 1 FROM message_out_files WHERE thread_id = $1 AND sub_thread = $2 AND send_id IS NULL`, [
    threadId,
    subThread,
  ]);
  if (other.rowCount) throw new AppError("CONFLICT", "Ton brouillon a déjà un fichier : envoie-le ou retire-le d'abord.");
  await db.query(`UPDATE message_out_files SET send_id = NULL, created_at = now() WHERE send_id = $1`, [sendId]);
}

/** L'envoi est confirmé : la messagerie a le fichier, SYLAS n'en garde que le nom et la taille. */
export async function forgetSentFiles(db: Queryable, threadId: string) {
  await db.query(
    `UPDATE message_out_files f SET content = NULL FROM message_sends s
      WHERE s.id = f.send_id AND s.status = 'sent' AND f.thread_id = $1 AND f.content IS NOT NULL`,
    [threadId],
  );
}

/** Les octets, pour l'aperçu d'Alex (`owner`) ou pour la relève du Mac, qui n'a que ceux d'un envoi qu'elle vient de prendre. */
export async function readOutFile(db: Queryable, keys: Keyring, input: { fileId: string } | { claimedSendId: string }) {
  const byFile = "fileId" in input;
  const row = (
    await db.query<{ id: string; name_encrypted: string; mime: string | null; content: Buffer }>(
      `SELECT f.id, f.name_encrypted, f.mime, f.content FROM message_out_files f LEFT JOIN message_sends s ON s.id = f.send_id
        WHERE f.content IS NOT NULL AND ${byFile ? "f.id = $1" : "f.send_id = $1 AND s.status = 'claimed'"}`,
      [byFile ? input.fileId : input.claimedSendId],
    )
  ).rows[0];
  if (!row) return null;
  return {
    bytes: decryptBytes(keys, row.content, contextOf(row.id)),
    mime: row.mime,
    name: decryptField(keys, row.name_encrypted, `${contextOf(row.id)}/nom`),
  };
}

/** Le ménage du worker. Un envoi qui attend encore son départ garde ses octets, quel que soit son âge. */
export async function purgeOutFiles(db: Queryable): Promise<number> {
  const drafts = await db.query(`DELETE FROM message_out_files WHERE send_id IS NULL AND created_at < now() - make_interval(days => $1)`, [
    OUT_FILE_KEEP_DAYS,
  ]);
  const sends = await db.query(
    `UPDATE message_out_files f SET content = NULL FROM message_sends s
      WHERE s.id = f.send_id AND f.content IS NOT NULL
        AND (s.status = 'sent' OR (s.status IN ('failed', 'uncertain', 'cancelled') AND f.created_at < now() - make_interval(days => $1)))`,
    [OUT_FILE_KEEP_DAYS],
  );
  return (drafts.rowCount ?? 0) + (sends.rowCount ?? 0);
}

type EchoMedia = { type: string; name?: string; size?: number; mime?: string };

/**
 * Ce message du fil est-il l'écho d'un envoi avec fichier ? Une messagerie peut recompresser une photo et perdre son nom :
 * « sure » demande une preuve (même texte écrit, même nom ou même taille) ; « possible » laisse Alex décider.
 */
export function fileEcho(
  entry: { text: string; media: EchoMedia[] },
  sent: { text: string; name: string; size: number; mime: string | null },
): "sure" | "possible" | null {
  if (!entry.media.length) return null;
  const text = sent.text.trim();
  if (text && entry.text.trim() === text) return "sure";
  const name = sent.name.toLowerCase();
  if (entry.media.some((m) => m.size === sent.size || m.name?.trim().toLowerCase() === name)) return "sure";
  const tab = tabOf({ type: "file", mime: sent.mime ?? undefined });
  return entry.media.some((m) => tabOf(m) === tab) ? "possible" : null;
}
