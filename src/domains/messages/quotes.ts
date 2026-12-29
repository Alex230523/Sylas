import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { parseEntry } from "./plain-text";

/** Le message auquel une réponse renvoie (MSG7) : assez pour le reconnaître, et son identifiant pour y aller. */
export type Quoted = { id: string; outgoing: boolean; author: string | null; excerpt: string; deleted: boolean };

/**
 * Retrouve les messages cités, par l'empreinte de leur identifiant natif, dans la même conversation seulement. Absent du
 * résultat : le message cité n'a pas été relevé.
 */
export async function quotedEntries(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  digests: readonly (string | null)[],
): Promise<Map<string, Quoted>> {
  const wanted = [...new Set(digests.filter((d): d is string => d !== null))];
  if (!wanted.length) return new Map();
  const rows = (
    await db.query<{ id: string; native_key: string; direction: "in" | "out"; content: string; deleted: boolean }>(
      `SELECT id, native_key, direction, content_encrypted AS content, deleted_at IS NOT NULL AS deleted
         FROM message_entries WHERE thread_id = $1 AND native_key = ANY($2)`,
      [threadId, wanted],
    )
  ).rows;
  return new Map(
    rows.map((r) => {
      const c = parseEntry(decryptField(keys, r.content, `message_entries/${r.id}`)) as {
        author: string | null;
        text: string;
        media: unknown[];
      };
      const excerpt = c.text.replace(/\s+/g, " ").trim();
      return [
        r.native_key,
        {
          id: r.id,
          outgoing: r.direction === "out",
          author: c.author,
          excerpt: excerpt.length > 140 ? `${excerpt.slice(0, 139)}…` : excerpt || (c.media.length ? "Pièce jointe" : ""),
          deleted: r.deleted,
        },
      ];
    }),
  );
}
