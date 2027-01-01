import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";

/** Messages regardés par groupe : assez pour trois visages, sans alourdir l'ouverture de Messages. */
const RECENT = 12;
export const MAX_PORTRAITS = 3;

/**
 * Les personnes qui ont écrit récemment dans chaque groupe (Communication V7, MSG5 et MSG7, étape 16B), pour composer son
 * portrait. Les sources ne transmettent ni photo de groupe, ni liste des membres : aucun effectif n'est donc avancé. Un
 * auteur n'est qu'un nom ici ; l'écran lui donne la photo d'une fiche seulement quand une seule fiche porte ce nom
 * (`photosByName`), sans jamais relier l'auteur à cette fiche.
 * Rien pour une conversation privée ou exclue.
 */
export async function groupPortraits(db: Queryable, keys: Keyring, threadIds: readonly string[]): Promise<Map<string, string[]>> {
  if (!threadIds.length) return new Map();
  const rows = (
    await db.query<{ thread_id: string; id: string; content: string }>(
      `SELECT t.id AS thread_id, e.id, e.content_encrypted AS content
         FROM message_threads t CROSS JOIN LATERAL (
           SELECT m.id, m.content_encrypted, m.sort_key FROM message_entries m
            WHERE m.thread_id = t.id AND m.direction = 'in' AND m.deleted_at IS NULL
            ORDER BY m.sort_key DESC, m.id DESC LIMIT ${RECENT}) e
        WHERE t.id = ANY($1::uuid[]) AND t.kind <> 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL
        ORDER BY t.id, e.sort_key DESC, e.id DESC`,
      [threadIds],
    )
  ).rows;
  const found = new Map<string, string[]>();
  for (const row of rows) {
    const names = found.get(row.thread_id) ?? [];
    if (names.length >= MAX_PORTRAITS) continue;
    const { author } = JSON.parse(decryptField(keys, row.content, `message_entries/${row.id}`)) as { author: string | null };
    if (author && !names.includes(author)) found.set(row.thread_id, [...names, author]);
  }
  // Un ordre fixe : le portrait ne change pas de disposition à chaque message.
  return new Map([...found].map(([id, names]) => [id, names.sort((a, b) => a.localeCompare(b, "fr"))]));
}
