import { createHash } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptBytes, encryptBytes, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { detectType, formatSize } from "./draft-attachments";

/**
 * Les logos des signatures (Communication V7, 11.3, étape 17C). L'image est redessinée dans le navigateur, gardée ici une
 * seule fois et citée par les signatures et les brouillons. Elle part dans le mail (Content-ID) : aucune adresse
 * publique, donc rien qui dise à quelqu'un quand un destinataire ouvre le mail.
 */
export const LOGO_MAX_BYTES = 300 * 1024;
const UNUSED_DAYS = 30;
const contextOf = (id: string) => `mail-logo:${id}`;

export const logoInput = z.strictObject({ bytes: z.instanceof(Buffer) });

export async function addLogo(db: Queryable, keyring: Keyring, input: z.input<typeof logoInput>, actor: Actor): Promise<{ id: string }> {
  const { bytes } = logoInput.parse(input);
  // Le type vient des octets. Ni SVG (un document exécutable), ni WebP (Outlook ne l'affiche pas).
  const mime = detectType("logo", bytes);
  if (mime !== "image/png" && mime !== "image/jpeg") throw new AppError("INVALID_INPUT", "Un logo est une image PNG ou JPEG.");
  if (bytes.length > LOGO_MAX_BYTES) throw new AppError("TOO_LARGE", `Un logo fait ${formatSize(LOGO_MAX_BYTES)} au plus.`);
  const digest = createHash("sha256").update(bytes).digest("hex");
  return withTransaction(db, async (client) => {
    const id = (await client.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]!.id;
    const row = (
      await client.query<{ id: string }>(
        `INSERT INTO mail_logos (id, mime, digest, size_bytes, content) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (digest) DO UPDATE SET used_at = now() RETURNING id`,
        [id, mime, digest, bytes.length, encryptBytes(keyring, bytes, contextOf(id))],
      )
    ).rows[0]!;
    if (row.id === id) await emitEvent(client, { type: "mail.logo_added", actor, payload: {} });
    return { id: row.id };
  });
}

export async function readLogo(db: Queryable, keyring: Keyring, id: string): Promise<{ mimeType: string; bytes: Buffer } | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<{ mime: string; content: Buffer }>("SELECT mime, content FROM mail_logos WHERE id = $1", [id])).rows[0];
  return row ? { mimeType: row.mime, bytes: decryptBytes(keyring, row.content, contextOf(id)) } : null;
}

/** Une signature ou un mail ne cite qu'un logo gardé ici. */
export async function requireLogo(db: Queryable, id: string): Promise<void> {
  const row = await db.query("UPDATE mail_logos SET used_at = now() WHERE id = $1", [id]);
  if (!row.rowCount) throw new AppError("INVALID_INPUT", "Ce logo n'est plus dans SYLAS : choisis-le à nouveau.");
}

/** Le ménage du worker : un logo que ni une signature ni un mail non envoyé ne cite, trente jours après son dernier usage. */
export async function purgeLogos(db: Queryable): Promise<number> {
  const result = await db.query(
    `DELETE FROM mail_logos l WHERE used_at < now() - make_interval(days => $1)
        AND NOT EXISTS (SELECT 1 FROM mail_signatures s WHERE s.logo->>'id' = l.id::text)
        AND NOT EXISTS (SELECT 1 FROM mail_drafts d WHERE d.signature_logo->>'id' = l.id::text AND d.status IN ('draft', 'queued', 'failed'))`,
    [UNUSED_DAYS],
  );
  return result.rowCount ?? 0;
}
