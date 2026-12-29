import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { foldText } from "../tasks/quick-add";
import { parseEntry } from "./plain-text";

/**
 * « Messages enregistrés » (Communication V7, MSG5, étape 15A) : des repères vers des bulles, dans SYLAS seulement. Le
 * texte n'est jamais copié : supprimé à la source, il l'est ici aussi, et la liste le dit. Une conversation privée n'y
 * montre pas son texte ; une conversation exclue n'y figure pas, comme partout ailleurs.
 */
export const SAVED_LIMIT = 500;

export const saveEntryInput = z.strictObject({ entryId: z.uuid(), saved: z.boolean() });

export async function saveEntry(db: Queryable, input: z.input<typeof saveEntryInput>, actor: Actor) {
  const data = saveEntryInput.parse(input);
  return withTransaction(db, async (client) => {
    if (data.saved) {
      const entry = await client.query("SELECT 1 FROM message_entries WHERE id = $1 AND deleted_at IS NULL FOR SHARE", [data.entryId]);
      if (!entry.rowCount) throw new AppError("NOT_FOUND", "Ce message n'existe plus.");
    }
    const changed = await client.query(
      data.saved
        ? "INSERT INTO message_saved_entries (entry_id) VALUES ($1) ON CONFLICT DO NOTHING"
        : "DELETE FROM message_saved_entries WHERE entry_id = $1",
      [data.entryId],
    );
    if (changed.rowCount)
      await emitEvent(client, { type: "messages.thread_settings_changed", actor, payload: { setting: "saved", value: data.saved } });
    return { saved: data.saved };
  });
}

export type SavedMessage = {
  entryId: string;
  threadId: string;
  platform: string;
  /** Le nom de la conversation, tel que la source le donne. */
  title: string;
  personId: string | null;
  outgoing: boolean;
  author: string | null;
  sentAt: Date;
  savedAt: Date;
  /** `null` : le texte ne se montre pas ici (conversation privée, ou message supprimé à la source). */
  text: string | null;
  media: number;
  state: "ok" | "private" | "deleted";
};

export async function listSaved(
  db: Queryable,
  keys: Keyring,
  filter: { q?: string; platform?: string } = {},
): Promise<{ messages: SavedMessage[]; total: number; platforms: string[]; partial: boolean }> {
  const rows = (
    await db.query<{
      id: string;
      thread_id: string;
      platform: string;
      title_encrypted: string | null;
      person_id: string | null;
      direction: "in" | "out";
      content_encrypted: string;
      sent_at: Date;
      saved_at: Date;
      deleted: boolean;
      private_mode: boolean;
    }>(
      `SELECT e.id, e.thread_id, a.platform, t.title_encrypted, t.person_id, e.direction, e.content_encrypted, e.sent_at, s.saved_at,
              e.deleted_at IS NOT NULL AS deleted, t.private_mode
         FROM message_saved_entries s JOIN message_entries e ON e.id = s.entry_id
         JOIN message_threads t ON t.id = e.thread_id JOIN message_accounts a ON a.id = t.account_id
        WHERE t.excluded_at IS NULL
        ORDER BY s.saved_at DESC, e.id LIMIT ${SAVED_LIMIT + 1}`,
    )
  ).rows;
  const all = rows.slice(0, SAVED_LIMIT).map((r): SavedMessage => {
    const state = r.deleted ? "deleted" : r.private_mode ? "private" : "ok";
    const content =
      state === "ok"
        ? (parseEntry(decryptField(keys, r.content_encrypted, `message_entries/${r.id}`)) as {
            author: string | null;
            text: string;
            media: unknown[];
          })
        : null;
    return {
      entryId: r.id,
      threadId: r.thread_id,
      platform: r.platform,
      title: r.title_encrypted ? decryptField(keys, r.title_encrypted, `message_threads/${r.thread_id}`) : "Conversation",
      personId: r.person_id,
      outgoing: r.direction === "out",
      author: content?.author ?? null,
      sentAt: r.sent_at,
      savedAt: r.saved_at,
      text: content?.text ?? null,
      media: content?.media.length ?? 0,
      state,
    };
  });
  const words = foldText(filter.q ?? "")
    .split(/\s+/)
    .filter(Boolean);
  const messages = all.filter((m) => {
    if (filter.platform && m.platform !== filter.platform) return false;
    const search = foldText([m.title, m.author, m.text].filter(Boolean).join(" "));
    return words.every((w) => search.includes(w));
  });
  return {
    messages,
    total: all.length,
    platforms: [...new Set(all.map((m) => m.platform))].sort((a, b) => a.localeCompare(b, "fr")),
    partial: rows.length > SAVED_LIMIT,
  };
}
