import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { isModuleEnabled } from "../../lib/modules/settings";
import { storeInVault } from "../documents/documents";
import { CATEGORY_IDS, sniffFileType, titleFromFileName } from "../documents/format";
import { DOCUMENT_CONTEXT, openFile, openText } from "../documents/secure";
import { readMedia } from "./medias";

/**
 * Ranger dans Documents une pièce apportée d'une conversation (V7 MSG9, étape 12B). Rien ne se range seul : Alex voit le
 * titre, la catégorie, le projet et un éventuel double avant de valider. Le fichier va au coffre chiffré.
 */
export type FilingProposal = {
  accepted: boolean;
  title: string;
  contextId: string | null;
  /** Le même contenu, à l'octet près, est déjà dans Documents. `title` null : un papier d'identité ou de santé. */
  duplicate: { id: string; title: string | null } | null;
};

/** Un document au contenu identique : comparé sur la taille d'abord, puis sur les octets. */
async function sameContent(db: Queryable, keys: Keyring, bytes: Buffer): Promise<FilingProposal["duplicate"]> {
  const rows = (
    await db.query<{ id: string; title: string; title_enc: string | null; category: string; content: Buffer }>(
      `SELECT d.item_id AS id, i.title, d.title_enc, d.category, f.content_enc AS content
         FROM documents d JOIN items i ON i.id = d.item_id JOIN document_files f ON f.document_item_id = d.item_id
        WHERE i.archived_at IS NULL AND d.size_bytes = $1 ORDER BY i.created_at LIMIT 20`,
      [bytes.length],
    )
  ).rows;
  const hit = rows.find((r) => openFile(keys, r.content, DOCUMENT_CONTEXT.content(r.id)).equals(bytes));
  if (!hit) return null;
  const secret = hit.category === "identite" || hit.category === "sante";
  return { id: hit.id, title: secret ? null : (openText(keys, hit.title_enc, DOCUMENT_CONTEXT.title(hit.id)) ?? hit.title) };
}

export async function proposeFiling(db: Queryable, keys: Keyring, id: string): Promise<FilingProposal> {
  if (!(await isModuleEnabled(db, "documents"))) throw new AppError("CONFLICT", "Le module Documents est coupé.");
  const media = await readMedia(db, keys, id);
  if (!media) throw new AppError("NOT_FOUND", "Cette pièce n'est plus dans SYLAS : redemande-la.");
  const context = await db.query<{ context_id: string | null }>(
    `SELECT t.context_id FROM message_media_files f JOIN message_entries e ON e.id = f.entry_id JOIN message_threads t ON t.id = e.thread_id
      WHERE f.id = $1`,
    [id],
  );
  return {
    accepted: sniffFileType(media.bytes) !== null,
    title: titleFromFileName(media.name ?? "Pièce jointe"),
    contextId: context.rows[0]?.context_id ?? null,
    duplicate: await sameContent(db, keys, media.bytes),
  };
}

export const filingInput = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200),
  category: z.enum(CATEGORY_IDS),
  contextId: z.string().max(64).nullable(),
  /** Alex a vu qu'un document identique existe, et en veut un second. */
  acceptDuplicate: z.boolean().default(false),
});

export async function fileMedia(
  db: Queryable,
  keys: Keyring,
  input: z.infer<typeof filingInput>,
  actor: Actor,
): Promise<{ documentId: string }> {
  if (!(await isModuleEnabled(db, "documents"))) throw new AppError("CONFLICT", "Le module Documents est coupé.");
  return withTransaction(db, async (client) => {
    // Un double clic attend ici : le second voit le document du premier et s'arrête.
    await client.query(`SELECT 1 FROM message_media_files WHERE id = $1 FOR UPDATE`, [input.id]);
    const media = await readMedia(client, keys, input.id);
    if (!media) throw new AppError("NOT_FOUND", "Cette pièce n'est plus dans SYLAS : redemande-la.");
    if (!input.acceptDuplicate && (await sameContent(client, keys, media.bytes)))
      throw new AppError("CONFLICT", "Ce fichier est déjà dans Documents.");
    const documentId = await storeInVault(
      client,
      keys,
      { title: input.title, category: input.category, contextId: input.contextId },
      { name: media.name ?? input.title, bytes: media.bytes },
      actor,
    );
    return { documentId };
  });
}
