import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { encryptField, decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { platforms, destination, type Platform } from "./share-format";
import type { Conversation } from "./inbox";
import { AppError } from "../../lib/errors";

export const shareSchema = z.strictObject({
  platform: z.enum(platforms),
  sender: z.string().trim().min(1).max(120),
  text: z.string().trim().min(1).max(4000),
  received: z.iso
    .datetime()
    .refine((v) => Date.parse(v) >= Date.UTC(2000, 0) && Date.parse(v) <= Date.now() + 60000, "Vérifie la date de réception."),
});
export async function shareMessage(db: Queryable, keys: Keyring, input: z.infer<typeof shareSchema>, actor: Actor, digest?: string) {
  return withTransaction(db, async (client) => {
    const id = randomUUID();
    const { platform, sender, text, received } = input;
    const stamp = new Date(received).toISOString();
    const fingerprint =
      digest ??
      createHash("sha256")
        .update(JSON.stringify([platform, sender, text, stamp]))
        .digest("hex");
    const content = encryptField(keys, JSON.stringify({ sender, text }), "shared_messages/" + id);
    const result = await client.query(
      "INSERT INTO shared_messages(id,platform,content_encrypted,received_at,fingerprint,from_bridge) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(fingerprint) DO NOTHING RETURNING id",
      [id, platform, content, stamp, fingerprint, !!digest],
    );
    if (!result.rows.length) return { created: false };
    await emitEvent(client, { type: "messages.shared_changed", actor, payload: { action: "created" } });
    return { created: true };
  });
}
export async function deleteShared(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const result = await client.query("DELETE FROM shared_messages WHERE id=$1 RETURNING id", [id]);
    if (!result.rows.length) throw new AppError("NOT_FOUND", "Cet extrait a déjà été supprimé.");
    await emitEvent(client, { type: "messages.shared_changed", actor, payload: { action: "deleted" } });
    return { deleted: true };
  });
}
export async function listShared(db: Queryable, keys: Keyring): Promise<Conversation[]> {
  const result = await db.query<{
    id: string;
    platform: Platform;
    content_encrypted: string;
    received_at: Date;
    person_id: string | null;
    context_id: string | null;
    due: string | null;
    from_bridge: boolean;
    link_revision: number;
  }>(
    "SELECT id,platform,from_bridge,content_encrypted,received_at,person_id,context_id,reply_due::text AS due,link_revision FROM shared_messages WHERE entry_id IS NULL ORDER BY received_at DESC,id LIMIT 201",
  );
  return result.rows.map((row) => {
    const { sender, text } = JSON.parse(decryptField(keys, row.content_encrypted, "shared_messages/" + row.id));
    return {
      key: "shared/" + row.id,
      sourceId: row.id,
      channel: row.platform,
      kind: "dm",
      sender,
      place: row.from_bridge ? "Beeper" : "Partagé",
      excerpt: text,
      messages: 1,
      received: row.received_at.getTime(),
      link: destination[row.platform],
      taskId: null,
      personId: row.person_id,
      contextId: row.context_id,
      due: row.due,
      revision: row.link_revision,
      showIdentity: false,
    };
  });
}
