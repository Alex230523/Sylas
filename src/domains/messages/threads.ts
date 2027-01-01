import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, encryptField, keyedDigest, keyedDigests, type Keyring } from "../../lib/crypto/field-encryption";
import { reconcileOutgoingEntry } from "./compose";
import { ENTRY_CONTEXT, THREAD_CONTEXT } from "./contexts";
import { plainMessageText } from "./plain-text";
import { entrySortKey } from "./sort-key";

export { entrySortKey };
import { inProjectSql } from "./projects";
import { quotedEntries, type Quoted } from "./quotes";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";

/**
 * Conversations durables (Communication V7, MSG2 et MSG3).
 *
 * Un fil = une conversation native d'un compte d'une source (un groupe WhatsApp, une conversation
 * privée Slack). Il garde ses messages dans les deux sens, dans l'ordre de la source, avec leurs
 * modifications et suppressions. Trois personnes sur trois plateformes font trois fils ; un même nom
 * ne fusionne jamais deux identités ; un renommage ne crée pas de fil.
 *
 * Les identifiants natifs ne sont jamais en clair dans une colonne indexée (empreinte à clé), et tout
 * ce qui est lisible (noms, textes, pièces jointes décrites) est chiffré ligne par ligne.
 */

export const THREAD_SOURCES = ["beeper", "slack"] as const;
export type ThreadSource = (typeof THREAD_SOURCES)[number];
export const THREAD_PLATFORMS = ["WhatsApp", "Messenger", "Instagram", "LinkedIn", "Slack"] as const;
export type ThreadPlatform = (typeof THREAD_PLATFORMS)[number];
export type ThreadKind = "direct" | "group" | "channel";

/** Au-delà, la relève coupe le texte et le dit (`truncated`) : rien n'est tronqué en silence. */
export const MAX_ENTRY_TEXT = 64_000;

const MEDIA_TYPES = ["image", "video", "audio", "file", "other"] as const;
export const mediaSchema = z.strictObject({
  type: z.enum(MEDIA_TYPES),
  name: z.string().max(300).optional(),
  size: z.number().int().nonnegative().optional(),
  mime: z.string().max(120).optional(),
  duration: z.number().nonnegative().optional(),
  voice: z.boolean().optional(),
});
export type EntryMedia = z.infer<typeof mediaSchema>;

const nativeId = z.string().min(1).max(500);

export type IncomingThread = {
  id: string;
  kind: ThreadKind;
  title?: string;
  /** Le dernier message lu dans la source, par sa clé d'ordre (Slack, 18A) : n'agit que s'il a avancé depuis le passage précédent. */
  readUpTo?: string;
  /** Non-lus d'après la source (MSG8, facultatif) : un fil lu sur le téléphone l'est aussi dans SYLAS. */
  unread?: number;
};
export type IncomingEntry = {
  chat: string;
  id: string;
  outgoing: boolean;
  sender?: string;
  timestamp: string;
  sortKey?: string;
  text: string;
  /** Longueur du texte à la source, quand la relève l'a coupé. */
  length?: number;
  truncated?: boolean;
  kind: "text" | "media" | "other";
  media: EntryMedia[];
  edited?: string;
  deleted?: boolean;
  replyTo?: string;
  /** Racine du fil de réponses où ce message est écrit (Slack, 16A). */
  threadRoot?: string;
  /** Empreinte du contrat 1 (`sha256([compte, conversation, message])`) : rattache l'ancien message isolé. */
  legacy?: string;
};
export type ThreadBatch = {
  source: ThreadSource;
  platform: ThreadPlatform;
  account: string;
  /** Rattrapage des archives : jamais de notification « nouveaux messages ». */
  backfill: boolean;
  /** Le rattrapage est arrivé au début de ce que la source restitue pour ce compte. */
  archiveComplete: boolean;
  chats: IncomingThread[];
  entries: IncomingEntry[];
  /** Fils dont le rattrapage est arrivé au premier message restitué (Slack, fil par fil). */
  completeChats?: string[];
};

/** Contrat 2 de la relève du Mac (Beeper) : deux sens, groupes, pièces jointes décrites, références stables. */
export const relayBatchInput = z.strictObject({
  version: z.literal(2),
  platform: z.enum(["WhatsApp", "Messenger", "Instagram", "LinkedIn"]),
  account: nativeId,
  backfill: z.boolean().default(false),
  archiveComplete: z.boolean().default(false),
  chats: z
    .array(
      z.strictObject({
        id: nativeId,
        type: z.enum(["single", "group"]),
        title: z.string().max(300).optional(),
        // MSG8 : facultatif ; un agent plus ancien ne l'envoie pas, et rien ne change pour lui.
        unread: z.number().int().nonnegative().max(1_000_000).optional(),
      }),
    )
    .max(60),
  items: z
    .array(
      z.strictObject({
        chat: nativeId,
        id: nativeId,
        outgoing: z.boolean(),
        sender: z.string().max(200).optional(),
        timestamp: z.iso
          .datetime({ offset: true })
          .refine((v) => Date.parse(v) >= Date.UTC(2000, 0) && Date.parse(v) <= Date.now() + 60_000, "Vérifie la date du message."),
        sortKey: z.string().max(100).optional(),
        text: z.string().max(MAX_ENTRY_TEXT).default(""),
        length: z.number().int().nonnegative().optional(),
        truncated: z.boolean().default(false),
        kind: z.enum(["text", "media", "other"]).default("text"),
        media: z.array(mediaSchema).max(20).default([]),
        edited: z.iso.datetime({ offset: true }).optional(),
        deleted: z.boolean().default(false),
        replyTo: nativeId.optional(),
        legacy: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      }),
    )
    .max(60),
});

export function relayBatch(input: z.infer<typeof relayBatchInput>): ThreadBatch {
  return {
    source: "beeper",
    platform: input.platform,
    account: input.account,
    backfill: input.backfill,
    archiveComplete: input.archiveComplete,
    chats: input.chats.map((c) => ({ id: c.id, kind: c.type === "group" ? "group" : "direct", title: c.title, unread: c.unread })),
    entries: input.items,
  };
}

type StoredContent = { author: string | null; text: string; media: EntryMedia[]; replyTo: string | null };

/** Un contenu relu : les messages reçus avant le nettoyage des `<br>` s'affichent propres sans être réécrits. */
function readStored(json: string): StoredContent {
  const content = JSON.parse(json) as StoredContent;
  return { ...content, text: plainMessageText(content.text) };
}

const ACCOUNT_CONTEXT = (source: ThreadSource) => `message_accounts/${source}`;

export type IngestResult = {
  created: number;
  updated: number;
  attached: number;
  skipped: number;
  freshIncoming: number;
  /** Conversation → heure du dernier message reçu qui peut alerter. */ freshThreads: Map<string, string>;
};

/** Range un lot de la relève : fils retrouvés ou créés, messages ajoutés, modifiés ou effacés, sans doublon. */
export async function ingestThreads(db: Queryable, keys: Keyring, batch: ThreadBatch, actor: Actor): Promise<IngestResult> {
  return withTransaction(db, async (client) => {
    const result: IngestResult = { created: 0, updated: 0, attached: 0, skipped: 0, freshIncoming: 0, freshThreads: new Map() };
    const revived = new Set<string>();
    const accountId = await ensureAccount(client, keys, batch);
    const declared = new Map(batch.chats.map((c) => [c.id, c]));
    const threads = new Map<string, { id: string; excluded: boolean; private: boolean }>();
    const withEntries = new Set(batch.entries.map((e) => e.chat));
    for (const chat of new Set([...declared.keys(), ...withEntries])) {
      // Relève 2.1 : un simple compte de non-lus ne crée pas une conversation vide ; elle naîtra avec ses messages.
      if (declared.get(chat)?.unread !== undefined && !withEntries.has(chat)) {
        const known = await client.query("SELECT 1 FROM message_threads WHERE account_id = $1 AND native_key = ANY($2)", [
          accountId,
          keyedDigests(keys, chat, THREAD_CONTEXT),
        ]);
        if (!known.rowCount) continue;
      }
      threads.set(chat, await ensureThread(client, keys, accountId, declared.get(chat) ?? { id: chat }));
    }
    const touched = new Set<string>();
    let oldest: string | null = null;
    for (const entry of batch.entries) {
      const thread = threads.get(entry.chat)!;
      if (thread.excluded) {
        result.skipped++;
        continue;
      }
      const outcome = await applyEntry(client, keys, thread.id, entry);
      if (outcome === "created") {
        result.created++;
        if (!entry.outgoing && !batch.backfill && !entry.deleted) {
          revived.add(thread.id);
          if (!thread.private) {
            result.freshIncoming++;
            if (entry.timestamp > (result.freshThreads.get(thread.id) ?? "")) result.freshThreads.set(thread.id, entry.timestamp);
          }
        }
      } else if (outcome === "updated") result.updated++;
      if (outcome !== "ignored") touched.add(thread.id);
      if (!oldest || entry.timestamp < oldest) oldest = entry.timestamp;
      if (entry.legacy && (await attachLegacy(client, thread.id, entry, keys))) result.attached++;
    }
    // Un rattrapage d'archives est de l'histoire : il ne fait pas monter les non-lus (MSG6, MSG8). Le curseur avance
    // jusqu'au plus récent message rattrapé, sans jamais reculer.
    if (batch.backfill) {
      const reached = new Map<string, string>();
      for (const entry of batch.entries) {
        const thread = threads.get(entry.chat)!;
        const key = entrySortKey(entry);
        if (!thread.excluded && key > (reached.get(thread.id) ?? "")) reached.set(thread.id, key);
      }
      for (const [threadId, key] of reached)
        await client.query(
          `UPDATE message_threads SET read_sort_key = $2, read_at = now() WHERE id = $1 AND (read_sort_key IS NULL OR read_sort_key < $2)`,
          [threadId, key],
        );
    }
    // Slack ne le dit pas pour toutes les conversations : quand Alex y a répondu, il avait lu ce qui précède (16A).
    if (batch.source === "slack" && !batch.backfill) {
      const answered = new Map<string, string>();
      for (const entry of batch.entries.filter((e) => e.outgoing)) {
        const { id } = threads.get(entry.chat)!;
        const key = entrySortKey(entry);
        if (key > (answered.get(id) ?? "")) answered.set(id, key);
      }
      for (const [threadId, key] of answered)
        await client.query(
          `UPDATE message_threads SET read_sort_key = $2, read_at = now() WHERE id = $1 AND (read_sort_key IS NULL OR read_sort_key < $2)`,
          [threadId, key],
        );
    }
    for (const chat of batch.chats) {
      const thread = threads.get(chat.id);
      if (thread && chat.unread !== undefined && !thread.excluded) await syncUnreadFromSource(client, thread.id, chat.unread);
    }
    for (const chat of batch.chats) {
      const thread = threads.get(chat.id);
      if (!thread || thread.excluded || !chat.readUpTo) continue;
      const key = entrySortKey({ sortKey: chat.readUpTo, timestamp: "", id: chat.readUpTo });
      await client.query(
        `UPDATE message_threads SET source_read_key = $2, read_sort_key = greatest(coalesce(read_sort_key, $2), $2), read_at = now()
          WHERE id = $1 AND (source_read_key IS NULL OR source_read_key < $2)`,
        [thread.id, key],
      );
    }
    for (const chat of batch.completeChats ?? []) {
      const thread = threads.get(chat) ?? (await ensureThread(client, keys, accountId, declared.get(chat) ?? { id: chat }));
      await client.query("UPDATE message_threads SET history_complete_at = coalesce(history_complete_at, now()) WHERE id = $1", [
        thread.id,
      ]);
    }
    // Un nouveau message reçu fait revenir une conversation archivée ; un rattrapage ou une réponse d'Alex, non.
    if (revived.size)
      await client.query("UPDATE message_threads SET archived_at = NULL WHERE id = ANY($1::uuid[]) AND archived_at IS NOT NULL", [
        [...revived],
      ]);
    if (touched.size) {
      await client.query(
        `UPDATE message_threads t SET
           last_message_at = (SELECT max(sent_at) FROM message_entries e WHERE e.thread_id = t.id AND e.deleted_at IS NULL),
           last_incoming_at = (SELECT max(sent_at) FROM message_entries e WHERE e.thread_id = t.id AND e.deleted_at IS NULL AND e.direction = 'in')
         WHERE t.id = ANY($1::uuid[])`,
        [[...touched]],
      );
    }
    await client.query(
      `UPDATE message_accounts SET
         oldest_seen_at = CASE WHEN $2::timestamptz IS NULL THEN oldest_seen_at ELSE least(coalesce(oldest_seen_at, $2), $2) END,
         last_received_at = CASE WHEN $3 THEN now() ELSE last_received_at END,
         history_complete_at = CASE WHEN $4 THEN coalesce(history_complete_at, now()) ELSE history_complete_at END
       WHERE id = $1`,
      [accountId, oldest, batch.entries.length > 0, batch.archiveComplete],
    );
    if (result.created || result.updated || result.attached || batch.archiveComplete || batch.completeChats?.length) {
      await emitEvent(client, {
        type: "messages.threads_ingested",
        actor,
        payload: { source: batch.source, created: result.created, updated: result.updated, attached: result.attached },
      });
    }
    return result;
  });
}

async function ensureAccount(db: Queryable, keys: Keyring, batch: ThreadBatch): Promise<string> {
  const context = ACCOUNT_CONTEXT(batch.source);
  const found = await db.query<{ id: string }>("SELECT id FROM message_accounts WHERE source = $1 AND account_key = ANY($2)", [
    batch.source,
    keyedDigests(keys, batch.account, context),
  ]);
  if (found.rows[0]) return found.rows[0].id;
  const created = await db.query<{ id: string }>(
    `INSERT INTO message_accounts (source, platform, account_key) VALUES ($1, $2, $3)
     ON CONFLICT (source, account_key) DO UPDATE SET platform = EXCLUDED.platform RETURNING id`,
    [batch.source, batch.platform, keyedDigest(keys, batch.account, context)],
  );
  return created.rows[0]!.id;
}

/**
 * La source dit combien de messages restent non lus (MSG8). SYLAS place son curseur pour que les N derniers
 * entrants le soient — sauf si une lecture faite dans SYLAS attend encore d'être reportée : un état ancien de
 * la source ne la fait pas régresser.
 */
async function syncUnreadFromSource(db: Queryable, threadId: string, unread: number) {
  const pending = await db.query("SELECT 1 FROM message_read_marks WHERE thread_id = $1 AND status = 'pending'", [threadId]);
  if (pending.rowCount) return;
  const keys = (
    await db.query<{ sort_key: string }>(
      `SELECT sort_key FROM message_entries WHERE thread_id = $1 AND deleted_at IS NULL ORDER BY sort_key DESC, id DESC`,
      [threadId],
    )
  ).rows;
  const incoming = (
    await db.query<{ sort_key: string }>(
      `SELECT sort_key FROM message_entries WHERE thread_id = $1 AND deleted_at IS NULL AND direction = 'in' ORDER BY sort_key DESC, id DESC`,
      [threadId],
    )
  ).rows;
  let cursor: string | null;
  if (unread === 0) cursor = keys[0]?.sort_key ?? null;
  else if (unread > incoming.length) cursor = null;
  else {
    // Juste avant le N-ième entrant en partant de la fin : le message le plus récent qui le précède.
    const firstUnread = incoming[unread - 1]!.sort_key;
    cursor = keys.find((k) => k.sort_key < firstUnread)?.sort_key ?? null;
  }
  await db.query(`UPDATE message_threads SET read_sort_key = $2, read_at = now() WHERE id = $1 AND read_sort_key IS DISTINCT FROM $2`, [
    threadId,
    cursor,
  ]);
}

/**
 * Un fil non décrit dans le lot (le relevé n'envoie la description que des conversations qu'il vient de lister)
 * garde son type et son nom : seul un fil décrit peut les changer. Un fil inconnu et non décrit naît « conversation ».
 */
async function ensureThread(db: Queryable, keys: Keyring, accountId: string, chat: Omit<IncomingThread, "kind"> & { kind?: ThreadKind }) {
  const found = await db.query<{ id: string; kind: ThreadKind; title_encrypted: string | null; excluded: boolean; private_mode: boolean }>(
    `SELECT id, kind, title_encrypted, excluded_at IS NOT NULL AS excluded, private_mode FROM message_threads
     WHERE account_id = $1 AND native_key = ANY($2) FOR UPDATE`,
    [accountId, keyedDigests(keys, chat.id, THREAD_CONTEXT)],
  );
  const row = found.rows[0];
  const title = chat.title?.trim() || null;
  if (row) {
    const current = row.title_encrypted ? decryptField(keys, row.title_encrypted, `message_threads/${row.id}`) : null;
    // Un renommage met le nom à jour, sans changer l'identité du fil ni son exclusion.
    if ((title && title !== current) || (chat.kind && row.kind !== chat.kind)) {
      await db.query("UPDATE message_threads SET title_encrypted = $2, kind = $3 WHERE id = $1", [
        row.id,
        title ? encryptField(keys, title, `message_threads/${row.id}`) : row.title_encrypted,
        chat.kind ?? row.kind,
      ]);
    }
    return { id: row.id, excluded: row.excluded, private: row.private_mode };
  }
  const id = randomUUID();
  await db.query(
    `INSERT INTO message_threads (id, account_id, native_key, native_ref_encrypted, kind, title_encrypted)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      id,
      accountId,
      keyedDigest(keys, chat.id, THREAD_CONTEXT),
      encryptField(keys, chat.id, `message_threads/${id}/native`),
      chat.kind ?? "direct",
      title ? encryptField(keys, title, `message_threads/${id}`) : null,
    ],
  );
  return { id, excluded: false, private: false };
}

async function applyEntry(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  entry: IncomingEntry,
): Promise<"created" | "updated" | "ignored"> {
  const found = await db.query<{ id: string; content_encrypted: string; edited_at: Date | null; deleted_at: Date | null }>(
    "SELECT id, content_encrypted, edited_at, deleted_at FROM message_entries WHERE thread_id = $1 AND native_key = ANY($2) FOR UPDATE",
    [threadId, keyedDigests(keys, entry.id, ENTRY_CONTEXT)],
  );
  const content: StoredContent = {
    author: entry.sender?.trim() || null,
    text: entry.deleted ? "" : plainMessageText(entry.text),
    media: entry.deleted ? [] : entry.media,
    replyTo: entry.replyTo ? keyedDigest(keys, entry.replyTo, ENTRY_CONTEXT) : null,
  };
  const row = found.rows[0];
  if (!row) {
    // Un message supprimé avant d'avoir été vu n'a rien à garder.
    if (entry.deleted) return "ignored";
    const id = randomUUID();
    await db.query(
      `INSERT INTO message_entries (id, thread_id, native_key, direction, content_encrypted, kind, sent_at, sort_key, text_length, truncated, edited_at, thread_root_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        threadId,
        keyedDigest(keys, entry.id, ENTRY_CONTEXT),
        entry.outgoing ? "out" : "in",
        encryptField(keys, JSON.stringify(content), `message_entries/${id}`),
        entry.kind,
        entry.timestamp,
        entrySortKey(entry),
        entry.length ?? [...entry.text].length,
        entry.truncated ?? false,
        entry.edited ?? null,
        entry.threadRoot ? keyedDigest(keys, entry.threadRoot, ENTRY_CONTEXT) : null,
      ],
    );
    // MSG9 : l'écho d'un message envoyé depuis SYLAS confirme l'envoi et rejoint sa bulle locale.
    if (entry.outgoing) await reconcileOutgoingEntry(db, keys, threadId, id, keyedDigest(keys, entry.id, ENTRY_CONTEXT), content);
    return "created";
  }
  if (row.deleted_at) return "ignored";
  if (entry.deleted) {
    // Suppression confirmée : le texte part de la base, la place du message reste dans le fil.
    await db.query(
      `UPDATE message_entries SET content_encrypted = $2, deleted_at = now(), revision = revision + 1, text_length = 0 WHERE id = $1`,
      [row.id, encryptField(keys, JSON.stringify(content), `message_entries/${row.id}`)],
    );
    // Un fichier déjà apporté dans SYLAS, et le texte d'un vocal, partent avec le message.
    await db.query(`DELETE FROM message_media_files WHERE entry_id = $1`, [row.id]);
    await db.query(`DELETE FROM message_transcripts WHERE entry_id = $1`, [row.id]);
    return "updated";
  }
  const previous = JSON.parse(decryptField(keys, row.content_encrypted, `message_entries/${row.id}`)) as StoredContent;
  const editedChanged = entry.edited !== undefined && new Date(entry.edited).toISOString() !== row.edited_at?.toISOString();
  if (previous.text === content.text && JSON.stringify(previous.media) === JSON.stringify(content.media) && !editedChanged)
    return "ignored";
  await db.query(
    `UPDATE message_entries SET content_encrypted = $2, edited_at = coalesce($3, edited_at), revision = revision + 1,
       text_length = $4, truncated = $5 WHERE id = $1`,
    [
      row.id,
      encryptField(keys, JSON.stringify(content), `message_entries/${row.id}`),
      entry.edited ?? null,
      entry.length ?? [...entry.text].length,
      entry.truncated ?? false,
    ],
  );
  return "updated";
}

/** Un ancien message isolé retrouvé par son empreinte d'origine : rattaché, et ses liens passent au fil. */
async function attachLegacy(db: Queryable, threadId: string, entry: IncomingEntry, keys: Keyring): Promise<boolean> {
  const attached = await db.query<{ person_id: string | null; context_id: string | null; reply_due: string | null }>(
    `UPDATE shared_messages s SET entry_id = e.id
       FROM message_entries e
      WHERE s.fingerprint = $1 AND s.entry_id IS NULL AND s.from_bridge
        AND e.thread_id = $2 AND e.native_key = ANY($3)
      RETURNING s.person_id, s.context_id, s.reply_due::text`,
    [entry.legacy, threadId, keyedDigests(keys, entry.id, ENTRY_CONTEXT)],
  );
  const links = attached.rows[0];
  if (!links) return false;
  // Les liens choisis par Alex sur l'ancien message ne se perdent pas ; ceux déjà posés sur le fil gagnent.
  await db.query(
    `UPDATE message_threads SET person_id = coalesce(person_id, $2), context_id = coalesce(context_id, $3),
       reply_due = coalesce(reply_due, $4::date) WHERE id = $1`,
    [threadId, links.person_id, links.context_id, links.reply_due],
  );
  return true;
}

/**
 * Où en est l'historique de fils connus par leur identifiant natif : le plus ancien message gardé et si
 * le début a été atteint. Sert au rattrapage des archives, fil par fil, sans relire ce qui est déjà là.
 */
export type ThreadHistory = {
  oldest: Date | null;
  /** Le plus récent message gardé hors des fils de réponses, par sa clé d'ordre : d'où reprendre. */
  newest: string | null;
  complete: boolean;
  excluded: boolean;
};
export async function threadHistory(
  db: Queryable,
  keys: Keyring,
  source: ThreadSource,
  account: string,
  chats: readonly string[],
): Promise<Map<string, ThreadHistory>> {
  const result = new Map<string, ThreadHistory>();
  const accountRow = (
    await db.query<{ id: string }>("SELECT id FROM message_accounts WHERE source = $1 AND account_key = ANY($2)", [
      source,
      keyedDigests(keys, account, ACCOUNT_CONTEXT(source)),
    ])
  ).rows[0];
  if (!accountRow) return result;
  for (const chat of chats) {
    const row = (
      await db.query<ThreadHistory>(
        `SELECT (SELECT min(sent_at) FROM message_entries e WHERE e.thread_id = t.id) AS oldest,
                (SELECT max(sort_key) FROM message_entries e WHERE e.thread_id = t.id AND e.thread_root_key IS NULL) AS newest,
                t.history_complete_at IS NOT NULL AS complete, t.excluded_at IS NOT NULL AS excluded
           FROM message_threads t WHERE t.account_id = $1 AND t.native_key = ANY($2)`,
        [accountRow.id, keyedDigests(keys, chat, THREAD_CONTEXT)],
      )
    ).rows[0];
    if (row) result.set(chat, row);
  }
  return result;
}

// ── Lecture ─────────────────────────────────────────────────────────────

export type ThreadSummary = {
  id: string;
  accountId: string;
  platform: ThreadPlatform;
  source: ThreadSource;
  kind: ThreadKind;
  title: string | null;
  excluded: boolean;
  privateMode: boolean;
  personId: string | null;
  contextId: string | null;
  due: string | null;
  revision: number;
  lastMessageAt: Date | null;
  /** Dernier message lisible (masqué en mode privé), avec son auteur et son sens. */
  last: { direction: "in" | "out"; author: string | null; text: string; media: number } | null;
  entries: number;
  historyComplete: boolean;
  oldestSeenAt: Date | null;
  /** MSG8 : où en est la lecture (ordre natif), et combien d'entrants la suivent. */
  readSortKey: string | null;
  unread: number;
  /** MSG5 : étoile « Favori » et épinglage, distincts ; catégories du fil entier. */
  favorite: boolean;
  pinned: boolean;
  /** Rangée dans SYLAS (09E) ; revient au prochain message reçu. */
  archived: boolean;
  /** En sourdine : lisible, mais hors des résumés, d'Aujourd'hui, des alertes et des compteurs. */
  muted: boolean;
  /** « Traduire ce fil » (17D). */
  translate: boolean;
  /** « Traité » depuis « À traiter » : vrai tant qu'aucun message n'est arrivé depuis le geste. */
  handled: boolean;
  categories: string[];
  /** Projets secondaires encore ouverts, sans le principal (15A). */
  otherProjects: string[];
};

type ThreadRow = {
  id: string;
  account_id: string;
  platform: ThreadPlatform;
  source: ThreadSource;
  kind: ThreadKind;
  title_encrypted: string | null;
  excluded: boolean;
  private_mode: boolean;
  person_id: string | null;
  context_id: string | null;
  due: string | null;
  link_revision: number;
  last_message_at: Date | null;
  last_id: string | null;
  last_direction: "in" | "out" | null;
  last_content: string | null;
  entries: number;
  history_complete: boolean;
  oldest_seen_at: Date | null;
  read_sort_key: string | null;
  favorite: boolean;
  pinned: boolean;
  archived: boolean;
  /** En sourdine : lisible, mais hors des résumés, d'Aujourd'hui, des alertes et des compteurs. */
  muted: boolean;
  translate: boolean;
  handled: boolean;
  unread: number;
  categories: string[];
  other_projects: string[];
};

const THREAD_SELECT = `SELECT t.id, a.id AS account_id, a.platform, a.source, t.kind, t.title_encrypted, t.excluded_at IS NOT NULL AS excluded, t.private_mode,
    t.person_id, t.context_id, t.reply_due::text AS due, t.link_revision, t.last_message_at,
    l.id AS last_id, l.direction AS last_direction, l.content_encrypted AS last_content,
    (SELECT count(*)::int FROM message_entries c WHERE c.thread_id = t.id AND c.deleted_at IS NULL) AS entries,
    (a.history_complete_at IS NOT NULL OR t.history_complete_at IS NOT NULL) AS history_complete,
    (SELECT min(sent_at) FROM message_entries o WHERE o.thread_id = t.id) AS oldest_seen_at,
    t.read_sort_key, t.favorite_at IS NOT NULL AS favorite, t.pinned_at IS NOT NULL AS pinned, t.archived_at IS NOT NULL AS archived, t.muted_at IS NOT NULL AS muted,
    (t.handled_at IS NOT NULL AND (t.last_incoming_at IS NULL OR t.handled_at >= t.last_incoming_at)) AS handled,
    t.translate_at IS NOT NULL AS translate,
    (SELECT count(*)::int FROM message_entries u WHERE u.thread_id = t.id AND u.direction = 'in' AND u.deleted_at IS NULL
        AND (t.read_sort_key IS NULL OR u.sort_key > t.read_sort_key)) AS unread,
    coalesce((SELECT array_agg(c.category_id ORDER BY c.category_id) FROM message_thread_categories c WHERE c.thread_id = t.id), '{}') AS categories,
    coalesce((SELECT array_agg(p.context_id ORDER BY p.created_at, p.context_id) FROM message_thread_contexts p
        JOIN contexts x ON x.id = p.context_id AND x.archived_at IS NULL
       WHERE p.thread_id = t.id AND p.context_id IS DISTINCT FROM t.context_id), '{}') AS other_projects
  FROM message_threads t JOIN message_accounts a ON a.id = t.account_id
  LEFT JOIN LATERAL (SELECT e.id, e.direction, e.content_encrypted FROM message_entries e
    WHERE e.thread_id = t.id AND e.deleted_at IS NULL ORDER BY e.sort_key DESC, e.id DESC LIMIT 1) l ON true`;

function toSummary(keys: Keyring, row: ThreadRow): ThreadSummary {
  const last =
    row.last_id && row.last_content && !row.private_mode
      ? readStored(decryptField(keys, row.last_content, `message_entries/${row.last_id}`))
      : null;
  return {
    id: row.id,
    accountId: row.account_id,
    platform: row.platform,
    source: row.source,
    kind: row.kind,
    title: row.title_encrypted ? decryptField(keys, row.title_encrypted, `message_threads/${row.id}`) : null,
    excluded: row.excluded,
    privateMode: row.private_mode,
    personId: row.person_id,
    contextId: row.context_id,
    due: row.due,
    revision: row.link_revision,
    lastMessageAt: row.last_message_at,
    last:
      last && row.last_direction ? { direction: row.last_direction, author: last.author, text: last.text, media: last.media.length } : null,
    entries: row.entries,
    historyComplete: row.history_complete,
    oldestSeenAt: row.oldest_seen_at,
    readSortKey: row.read_sort_key,
    unread: row.unread,
    favorite: row.favorite,
    pinned: row.pinned,
    archived: row.archived,
    muted: row.muted,
    translate: row.translate,
    handled: row.handled,
    categories: row.categories,
    otherProjects: row.other_projects,
  };
}

/** Liste des fils, du plus récent au plus ancien, page par page (curseur = dernier fil de la page précédente). */
export async function listThreads(
  db: Queryable,
  keys: Keyring,
  options: { limit?: number; after?: { at: Date | null; id: string }; includeExcluded?: boolean; source?: ThreadSource } = {},
): Promise<{ threads: ThreadSummary[]; next: { at: Date | null; id: string } | null }> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const rows = (
    await db.query<ThreadRow>(
      `${THREAD_SELECT}
       WHERE ($1 OR t.excluded_at IS NULL) AND ($2::text IS NULL OR a.source = $2)
         AND ($3::uuid IS NULL OR (coalesce(t.last_message_at, '-infinity'), t.id) < (coalesce($4::timestamptz, '-infinity'), $3::uuid))
       ORDER BY coalesce(t.last_message_at, '-infinity') DESC, t.id DESC
       LIMIT $5`,
      [options.includeExcluded ?? false, options.source ?? null, options.after?.id ?? null, options.after?.at ?? null, limit + 1],
    )
  ).rows;
  const page = rows.slice(0, limit).map((row) => toSummary(keys, row));
  const tail = page.at(-1);
  return { threads: page, next: rows.length > limit && tail ? { at: tail.lastMessageAt, id: tail.id } : null };
}

/**
 * Les conversations reliées à une personne (V7 C5, bande de la fiche) : d'abord les échanges directs, puis les
 * groupes, chacun du plus récent au plus ancien. Un fil exclu n'y figure pas ; un fil privé garde son titre
 * mais jamais son dernier message (comme ailleurs).
 */
export async function threadsForPerson(db: Queryable, keys: Keyring, personId: string, limit = 12): Promise<ThreadSummary[]> {
  const rows = (
    await db.query<ThreadRow>(
      `${THREAD_SELECT}
       WHERE t.person_id = $1 AND t.excluded_at IS NULL
       ORDER BY (t.kind = 'direct') DESC, coalesce(t.last_message_at, '-infinity') DESC, t.id DESC
       LIMIT $2`,
      [personId, Math.min(Math.max(limit, 1), 50)],
    )
  ).rows;
  return rows.map((row) => toSummary(keys, row));
}

/** Le nom des comptes d'une plateforme qui en a plusieurs (« WhatsApp, compte 2 »), numérotés comme dans les réglages. */
export async function accountNames(db: Queryable): Promise<Map<string, string>> {
  const rows = (
    await db.query<{ id: string; platform: string; n: number; total: number }>(
      `SELECT id, platform, row_number() OVER (PARTITION BY platform ORDER BY source, created_at, id)::int AS n,
              count(*) OVER (PARTITION BY platform)::int AS total FROM message_accounts ORDER BY platform, n`,
    )
  ).rows;
  return new Map(rows.filter((r) => r.total > 1).map((r) => [r.id, `${r.platform}, compte ${r.n}`]));
}

export type ProjectThread = { id: string; title: string; platform: string; group: boolean; at: string | null; unread: number };

/**
 * Les conversations d'un projet, principal ou secondaire, pour son onglet Communication (15B) : les plus récentes de
 * chaque sorte et leur nombre. Aucun message n'est lu ni déchiffré, seulement le nom de la conversation.
 */
export async function threadsForProject(
  db: Queryable,
  keys: Keyring,
  contextId: string,
  limit = 8,
): Promise<{ direct: ProjectThread[]; directTotal: number; groups: ProjectThread[]; groupsTotal: number }> {
  const rows = (
    await db.query<{
      id: string;
      title: string | null;
      person: string | null;
      platform: string;
      grouped: boolean;
      at: Date | null;
      unread: number;
      total: number;
    }>(
      `SELECT x.*, (SELECT count(*)::int FROM message_entries u WHERE u.thread_id = x.id AND u.direction = 'in' AND u.deleted_at IS NULL
                      AND (x.cursor IS NULL OR u.sort_key > x.cursor)) AS unread
         FROM (SELECT t.id, t.title_encrypted AS title, i.title AS person, a.platform, t.kind <> 'direct' AS grouped, t.last_message_at AS at,
                      t.read_sort_key AS cursor, count(*) OVER (PARTITION BY t.kind <> 'direct')::int AS total,
                      row_number() OVER (PARTITION BY t.kind <> 'direct' ORDER BY t.last_message_at DESC NULLS LAST, t.id) AS rank
                 FROM message_threads t JOIN message_accounts a ON a.id = t.account_id
                 LEFT JOIN items i ON i.id = t.person_id AND i.archived_at IS NULL
                WHERE t.excluded_at IS NULL AND t.archived_at IS NULL AND ${inProjectSql("$1")}) x
        WHERE x.rank <= $2 ORDER BY x.rank`,
      [contextId, limit],
    )
  ).rows;
  const pick = (grouped: boolean) => {
    const list = rows.filter((r) => r.grouped === grouped);
    return {
      total: list[0]?.total ?? 0,
      list: list.map((r) => ({
        id: r.id,
        title: r.person ?? (r.title ? decryptField(keys, r.title, `message_threads/${r.id}`) : grouped ? "Groupe" : "Conversation"),
        platform: r.platform,
        group: grouped,
        at: r.at?.toISOString() ?? null,
        unread: r.unread,
      })),
    };
  };
  const [direct, groups] = [pick(false), pick(true)];
  return { direct: direct.list, directTotal: direct.total, groups: groups.list, groupsTotal: groups.total };
}

export async function getThread(db: Queryable, keys: Keyring, id: string): Promise<ThreadSummary | null> {
  const row = (await db.query<ThreadRow>(`${THREAD_SELECT} WHERE t.id = $1`, [id])).rows[0];
  return row ? toSummary(keys, row) : null;
}

export type ThreadEntry = {
  id: string;
  direction: "in" | "out";
  author: string | null;
  text: string;
  media: EntryMedia[];
  kind: "text" | "media" | "other";
  sentAt: Date;
  editedAt: Date | null;
  deleted: boolean;
  truncated: boolean;
  textLength: number;
  replyTo: string | null;
  /** Le message cité, s'il a été relevé (15A). */
  quoted: Quoted | null;
  /** Dans « Messages enregistrés ». */
  saved: boolean;
  /** Réponses gardées dans le fil ouvert par ce message (Slack, 16A). */
  replies: number;
  sortKey: string;
};

type EntryRow = {
  id: string;
  direction: "in" | "out";
  content_encrypted: string;
  kind: "text" | "media" | "other";
  sent_at: Date;
  edited_at: Date | null;
  deleted_at: Date | null;
  truncated: boolean;
  text_length: number;
  sort_key: string;
  saved: boolean;
  replies: number;
};
const ENTRY_COLUMNS = `e.id, e.direction, e.content_encrypted, e.kind, e.sent_at, e.edited_at, e.deleted_at, e.truncated, e.text_length, e.sort_key,
    EXISTS (SELECT 1 FROM message_saved_entries s WHERE s.entry_id = e.id) AS saved,
    (SELECT count(*)::int FROM message_entries r WHERE r.thread_id = e.thread_id AND r.thread_root_key = e.native_key AND r.deleted_at IS NULL) AS replies`;

async function readEntries(db: Queryable, keys: Keyring, threadId: string, rows: readonly EntryRow[]): Promise<ThreadEntry[]> {
  const entries = rows.map((row) => {
    const content = readStored(decryptField(keys, row.content_encrypted, `message_entries/${row.id}`));
    return {
      id: row.id,
      direction: row.direction,
      author: content.author,
      text: content.text,
      media: content.media,
      kind: row.kind,
      sentAt: row.sent_at,
      editedAt: row.edited_at,
      deleted: row.deleted_at !== null,
      truncated: row.truncated,
      textLength: row.text_length,
      replyTo: content.replyTo,
      saved: row.saved,
      replies: row.replies,
      sortKey: row.sort_key,
    };
  });
  const quoted = await quotedEntries(
    db,
    keys,
    threadId,
    entries.map((e) => e.replyTo),
  );
  return entries.map((e) => ({ ...e, quoted: (e.replyTo && quoted.get(e.replyTo)) || null }));
}

/**
 * Une page de messages d'un fil, dans l'ordre chronologique. Sans curseur : les plus récents ;
 * `before` = clé de tri du premier message affiché, pour remonter sans trou ni doublon.
 */
export async function threadEntries(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  options: { limit?: number; before?: { sortKey: string; id: string } } = {},
): Promise<{ entries: ThreadEntry[]; hasMore: boolean }> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const rows = (
    await db.query<EntryRow>(
      `SELECT ${ENTRY_COLUMNS} FROM message_entries e
        WHERE e.thread_id = $1 AND ($2::text IS NULL OR (e.sort_key, e.id) < ($2, $3::uuid))
        ORDER BY e.sort_key DESC, e.id DESC LIMIT $4`,
      [threadId, options.before?.sortKey ?? null, options.before?.id ?? null, limit + 1],
    )
  ).rows;
  return { entries: await readEntries(db, keys, threadId, rows.slice(0, limit).reverse()), hasMore: rows.length > limit };
}

const SUB_THREAD_LIMIT = 300;

/** Un fil de réponses Slack (MSG7, étape 16A), depuis sa racine ou l'une de ses réponses : la racine, puis les réponses. */
export async function subThread(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  entryId: string,
): Promise<{ root: ThreadEntry | null; replies: ThreadEntry[]; partial: boolean }> {
  const found = (
    await db.query<{ root: string }>(
      "SELECT coalesce(thread_root_key, native_key) AS root FROM message_entries WHERE id = $1 AND thread_id = $2",
      [entryId, threadId],
    )
  ).rows[0];
  if (!found) throw new AppError("NOT_FOUND", "Message introuvable dans cette conversation.");
  const rows = (
    await db.query<EntryRow & { is_root: boolean }>(
      `SELECT ${ENTRY_COLUMNS}, e.native_key = $2 AS is_root FROM message_entries e
        WHERE e.thread_id = $1 AND (e.native_key = $2 OR e.thread_root_key = $2)
        ORDER BY e.native_key = $2 DESC, e.sort_key, e.id LIMIT ${SUB_THREAD_LIMIT + 1}`,
      [threadId, found.root],
    )
  ).rows;
  const entries = await readEntries(db, keys, threadId, rows.slice(0, SUB_THREAD_LIMIT));
  const hasRoot = Boolean(rows[0]?.is_root);
  return { root: hasRoot ? entries[0]! : null, replies: hasRoot ? entries.slice(1) : entries, partial: rows.length > SUB_THREAD_LIMIT };
}

// ── Réglages : exclusion, mode privé, copie locale ──────────────────────

export const threadSettingInput = z.strictObject({ id: z.uuid(), value: z.boolean() });

/** Exclure un fil (MSG3) : plus rien n'est relevé ; ce qui est déjà là reste, jusqu'à « Effacer la copie locale ». */
export async function setThreadExcluded(db: Queryable, input: z.infer<typeof threadSettingInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE message_threads SET excluded_at = CASE WHEN $2 THEN coalesce(excluded_at, now()) ELSE NULL END WHERE id = $1 RETURNING id`,
      [input.id, input.value],
    );
    if (!result.rows.length) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    await emitEvent(client, { type: "messages.thread_settings_changed", actor, payload: { setting: "excluded", value: input.value } });
    return { saved: true };
  });
}

/** Mode privé (MSG3) : le fil reste lisible par Alex, mais n'apparaît plus en aperçu, en recherche ni en synthèse. */
export async function setThreadPrivate(db: Queryable, input: z.infer<typeof threadSettingInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const result = await client.query("UPDATE message_threads SET private_mode = $2 WHERE id = $1 RETURNING id", [input.id, input.value]);
    if (!result.rows.length) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    await emitEvent(client, { type: "messages.thread_settings_changed", actor, payload: { setting: "private", value: input.value } });
    return { saved: true };
  });
}

/**
 * Effacer la copie locale d'un fil exclu : ses messages partent de SYLAS, jamais de l'application
 * d'origine. Le fil exclu reste connu (sans contenu) pour que l'exclusion tienne à la prochaine relève.
 */
export async function purgeThreadCopy(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const thread = await client.query<{ excluded: boolean }>(
      "SELECT excluded_at IS NOT NULL AS excluded FROM message_threads WHERE id = $1 FOR UPDATE",
      [id],
    );
    if (!thread.rows[0]) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    if (!thread.rows[0].excluded)
      throw new AppError("CONFLICT", "Exclus d'abord cette conversation : sinon la prochaine relève la recopierait.");
    const removed = await client.query("DELETE FROM message_entries WHERE thread_id = $1", [id]);
    await client.query("UPDATE message_threads SET last_message_at = NULL, last_incoming_at = NULL WHERE id = $1", [id]);
    await emitEvent(client, { type: "messages.thread_settings_changed", actor, payload: { setting: "purged", value: true } });
    return { removed: removed.rowCount ?? 0 };
  });
}
