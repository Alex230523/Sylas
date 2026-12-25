import { z } from "zod";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { sentences, whenOf } from "../engagements/detect";
import { quotedEntries } from "./quotes";

/**
 * Filtrer un groupe (Communication V7, MSG7, choix 37, étape 15A) : réponses à mes messages, une personne, fichiers, dates
 * ou échéances. Les décisions ont déjà leur lecture (`engagements/decisions.ts`). La relève ne transmet ni les mentions,
 * ni les administrateurs, ni les sondages : l'écran le dit, il n'affiche pas « aucun ».
 */
export const THREAD_FILTERS = ["reponses", "fichiers", "dates"] as const;
export type ThreadFilter = (typeof THREAD_FILTERS)[number];

export const threadFilterQuery = z
  .object({
    type: z.enum(THREAD_FILTERS).optional(),
    /** Une chaîne vide : mes propres messages. */
    author: z.string().max(200).optional(),
    before: z.object({ sortKey: z.string().max(120), id: z.uuid() }).optional(),
  })
  .refine((q) => q.type !== undefined || q.author !== undefined, "Choisis un filtre.");

export type FilteredMessage = {
  entryId: string;
  outgoing: boolean;
  author: string | null;
  sentAt: Date;
  text: string;
  media: number;
  /** La phrase datée et le jour qu'elle dit ; `date` nulle : jour laissé en toutes lettres. */
  when: { sentence: string; date: string | null } | null;
};
export type FilteredThread = {
  items: FilteredMessage[];
  authors: string[];
  /** Mode privé : les dates ne s'y cherchent pas. */
  hidden: boolean;
  next: { sortKey: string; id: string } | null;
  scannedTo: Date | null;
};

const PAGE = 40;
const SCAN = 500;
const MAX_SCANS = 8;

function dated(text: string, at: Date): FilteredMessage["when"] {
  for (const sentence of sentences(text)) {
    const when = whenOf(sentence, at);
    if (when.date || when.vague) return { sentence, date: when.date };
  }
  return null;
}

/** Du plus récent au plus ancien, par tranches bornées ; `next` dit qu'il reste des messages à regarder. */
export async function filterThread(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  input: z.input<typeof threadFilterQuery>,
): Promise<FilteredThread> {
  const q = threadFilterQuery.parse(input);
  const thread = (await db.query<{ private_mode: boolean }>("SELECT private_mode FROM message_threads WHERE id = $1", [threadId])).rows[0];
  if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
  if (q.type === "dates" && thread.private_mode) return { items: [], authors: [], hidden: true, next: null, scannedTo: null };
  const items: FilteredMessage[] = [];
  const authors = new Set<string>();
  let cursor = q.before ?? null;
  let scannedTo: Date | null = null;
  let more = true;
  for (let scan = 0; scan < MAX_SCANS && more && items.length < PAGE; scan++) {
    const rows = (
      await db.query<{ id: string; direction: "in" | "out"; content: string; sent_at: Date; sort_key: string }>(
        `SELECT id, direction, content_encrypted AS content, sent_at, sort_key FROM message_entries
          WHERE thread_id = $1 AND deleted_at IS NULL AND ($2::text IS NULL OR (sort_key, id) < ($2, $3::uuid))
          ORDER BY sort_key DESC, id DESC LIMIT ${SCAN}`,
        [threadId, cursor?.sortKey ?? null, cursor?.id ?? null],
      )
    ).rows;
    more = rows.length === SCAN;
    const contents = rows.map(
      (r) =>
        JSON.parse(decryptField(keys, r.content, `message_entries/${r.id}`)) as {
          author: string | null;
          text: string;
          media: unknown[];
          replyTo: string | null;
        },
    );
    const quoted =
      q.type === "reponses"
        ? await quotedEntries(
            db,
            keys,
            threadId,
            contents.map((c) => c.replyTo),
          )
        : null;
    for (const [i, row] of rows.entries()) {
      const c = contents[i]!;
      const outgoing = row.direction === "out";
      if (c.author && !outgoing) authors.add(c.author);
      cursor = { sortKey: row.sort_key, id: row.id };
      scannedTo = row.sent_at;
      if (q.author !== undefined && (outgoing ? "" : (c.author ?? "?")) !== q.author) continue;
      if (q.type === "fichiers" && !c.media.length) continue;
      if (q.type === "reponses" && (outgoing || !c.replyTo || !quoted!.get(c.replyTo)?.outgoing)) continue;
      const when = q.type === "dates" ? dated(c.text, row.sent_at) : null;
      if (q.type === "dates" && !when) continue;
      items.push({ entryId: row.id, outgoing, author: c.author, sentAt: row.sent_at, text: c.text, media: c.media.length, when });
      if (items.length >= PAGE) {
        more = more || i < rows.length - 1;
        break;
      }
    }
  }
  return { items, authors: [...authors].sort((a, b) => a.localeCompare(b, "fr")), hidden: false, next: more ? cursor : null, scannedTo };
}
