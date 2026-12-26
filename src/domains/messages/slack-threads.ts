import { decryptField, keyedDigests, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import type { SlackWaiting } from "../mail/slack";
import { ENTRY_CONTEXT, THREAD_CONTEXT } from "./contexts";
import type { Conversation } from "./inbox";
import { entrySortKey } from "./sort-key";

/**
 * Conversations privées de Slack (Communication V7, étape 16A). Un échange en attente et sa conversation gardée ne font
 * qu'une ligne : ce qui est choisi sur l'une (contact, projet, échéance) vaut pour l'autre. Lecture seule, comme toujours.
 */

/** Après chaque relève : relier les messages privés en attente à leur conversation, sans perdre ce qu'Alex y avait choisi. */
export async function linkSlackThreads(db: Queryable, keys: Keyring, connectorId: string): Promise<number> {
  const waiting = (
    await db.query<{ id: string; channel_id: string }>(
      "SELECT id, channel_id FROM slack_waiting WHERE connector_id = $1 AND kind = 'dm' AND thread_id IS NULL",
      [connectorId],
    )
  ).rows;
  let linked = 0;
  for (const w of waiting) {
    const thread = (
      await db.query<{ id: string }>(
        `SELECT t.id FROM message_threads t JOIN message_accounts a ON a.id = t.account_id AND a.source = 'slack' WHERE t.native_key = ANY($1)`,
        [keyedDigests(keys, w.channel_id, THREAD_CONTEXT)],
      )
    ).rows[0];
    if (!thread) continue;
    linked++;
    // Un choix déjà fait sur la conversation l'emporte ; sinon elle reprend celui de l'échange.
    await db.query(
      `UPDATE message_threads t SET person_id = coalesce(t.person_id, w.person_id), context_id = coalesce(t.context_id, w.context_id),
              reply_due = coalesce(t.reply_due, w.reply_due)
         FROM slack_waiting w WHERE w.id = $1 AND t.id = $2`,
      [w.id, thread.id],
    );
    await db.query(
      `UPDATE slack_waiting w SET thread_id = t.id, person_id = t.person_id, context_id = t.context_id, reply_due = t.reply_due,
              show_identity = w.show_identity AND w.person_id IS NOT DISTINCT FROM t.person_id
         FROM message_threads t WHERE w.id = $1 AND t.id = $2`,
      [w.id, thread.id],
    );
    // Le brouillon commencé sur l'échange suit la conversation, sauf si elle en a déjà un.
    await db.query(
      `UPDATE message_drafts d SET conversation_key = 'thread/' || $2::text, thread_id = $2::uuid
        WHERE d.conversation_key = 'slack/' || $1::text
          AND NOT EXISTS (SELECT 1 FROM message_drafts x WHERE x.owner = d.owner AND x.sub_thread = d.sub_thread AND x.conversation_key = 'thread/' || $2::text)`,
      [w.id, thread.id],
    );
  }
  // Une échéance tombe quand un nouveau message arrive après une réponse : la conversation suit l'échange.
  await db.query(
    `UPDATE message_threads t SET reply_due = w.reply_due FROM slack_waiting w
      WHERE w.connector_id = $1 AND w.kind = 'dm' AND w.thread_id = t.id AND w.status = 'waiting' AND t.reply_due IS DISTINCT FROM w.reply_due`,
    [connectorId],
  );
  return linked;
}

/** Contact, projet et échéance choisis sur la conversation : l'échange en attente les reprend (alertes, tâche créée). */
export const mirrorToWaiting = (db: Queryable, threadId: string) =>
  db.query(
    `UPDATE slack_waiting w SET person_id = t.person_id, context_id = t.context_id, reply_due = t.reply_due,
            show_identity = w.show_identity AND w.person_id IS NOT DISTINCT FROM t.person_id, link_revision = w.link_revision + 1
       FROM message_threads t WHERE t.id = $1 AND w.thread_id = t.id AND w.kind = 'dm'`,
    [threadId],
  );

/** L'inverse : choisi sur l'échange en attente, repris par sa conversation. Rend le projet qu'elle avait. */
export async function mirrorToThread(db: Queryable, waitingId: string): Promise<{ threadId: string; before: string | null } | null> {
  const row = (
    await db.query<{ id: string; before: string | null }>(
      `SELECT t.id, t.context_id AS before FROM slack_waiting w JOIN message_threads t ON t.id = w.thread_id WHERE w.id = $1 AND w.kind = 'dm' FOR UPDATE OF t`,
      [waitingId],
    )
  ).rows[0];
  if (!row) return null;
  await db.query(
    `UPDATE message_threads t SET person_id = w.person_id, context_id = w.context_id, reply_due = w.reply_due, link_revision = t.link_revision + 1
       FROM slack_waiting w WHERE w.id = $1 AND t.id = w.thread_id`,
    [waitingId],
  );
  return { threadId: row.id, before: row.before };
}

/** L'heure Slack d'une clé d'ordre : elle y est complétée de zéros (« 0000…1767254400.000100000 »). */
export const slackTs = (sortKey: string) => sortKey.replace(/^0+/, "").slice(0, -3);

/**
 * Une mention rejoint son message dans son canal gardé (18A) : elle s'y ouvre, et le mode privé ou l'exclusion du canal
 * vaut pour elle. Contact, projet et échéance restent les siens : un canal n'est pas un échange.
 */
export async function linkSlackMentions(db: Queryable, keys: Keyring, connectorId: string): Promise<void> {
  const mentions = (
    await db.query<{ id: string; channel_id: string; message_ts: string }>(
      "SELECT id, channel_id, message_ts FROM slack_waiting WHERE connector_id = $1 AND kind = 'mention' AND status = 'waiting' AND entry_id IS NULL",
      [connectorId],
    )
  ).rows;
  for (const m of mentions)
    await db.query(
      `UPDATE slack_waiting w SET thread_id = t.id,
              entry_id = (SELECT e.id FROM message_entries e WHERE e.thread_id = t.id AND e.native_key = ANY($3) AND e.deleted_at IS NULL)
         FROM message_threads t JOIN message_accounts a ON a.id = t.account_id AND a.source = 'slack'
        WHERE w.id = $1 AND t.native_key = ANY($2)`,
      [m.id, keyedDigests(keys, m.channel_id, THREAD_CONTEXT), keyedDigests(keys, m.message_ts, ENTRY_CONTEXT)],
    );
}

export type SlackRoot = { chat: string; root: string; latestReply: string };

/** Les fils dont la dernière réponse n'est pas encore gardée, et d'où reprendre. Ni conversation exclue, ni fil à jour. */
export async function staleSlackThreads(
  db: Queryable,
  keys: Keyring,
  roots: readonly SlackRoot[],
): Promise<(SlackRoot & { since: string | null })[]> {
  const stale: (SlackRoot & { since: string | null })[] = [];
  for (const r of roots) {
    const row = (
      await db.query<{ excluded: boolean; last: string | null }>(
        `SELECT t.excluded_at IS NOT NULL AS excluded,
                (SELECT max(e.sort_key) FROM message_entries e WHERE e.thread_id = t.id AND e.thread_root_key = ANY($2)) AS last
           FROM message_threads t JOIN message_accounts a ON a.id = t.account_id AND a.source = 'slack' WHERE t.native_key = ANY($1)`,
        [keyedDigests(keys, r.chat, THREAD_CONTEXT), keyedDigests(keys, r.root, ENTRY_CONTEXT)],
      )
    ).rows[0];
    if (!row || row.excluded) continue;
    if (row.last && row.last >= entrySortKey({ sortKey: r.latestReply, timestamp: "", id: r.latestReply })) continue;
    stale.push({ ...r, since: row.last ? slackTs(row.last) : null });
  }
  return stale;
}

/** L'adresse de chaque conversation dans Slack ; l'identifiant natif n'est déchiffré que pour ce lien. */
export async function slackThreadLinks(
  db: Queryable,
  keys: Keyring,
  teamUrl: string,
  threadIds: readonly string[],
): Promise<Map<string, string>> {
  if (!threadIds.length) return new Map();
  const rows = (
    await db.query<{ id: string; ref: string }>(
      "SELECT id, native_ref_encrypted AS ref FROM message_threads WHERE id = ANY($1) AND native_ref_encrypted IS NOT NULL",
      [threadIds],
    )
  ).rows;
  const base = teamUrl.replace(/\/+$/, "");
  return new Map(rows.map((r) => [r.id, `${base}/archives/${decryptField(keys, r.ref, `message_threads/${r.id}/native`)}`]));
}

/** Une ligne par conversation : l'échange en attente rejoint la sienne ; une mention de canal garde la sienne. */
export function mergeWaiting(waiting: readonly SlackWaiting[], threads: readonly Conversation[], lone: (w: SlackWaiting) => Conversation) {
  const byThread = new Map(waiting.flatMap((w) => (w.threadId ? [[w.threadId, w] as const] : [])));
  const shown = new Set(threads.map((t) => t.threadId));
  return [
    ...waiting.filter((w) => !w.threadId || !shown.has(w.threadId)).map(lone),
    ...threads.map((t): Conversation => {
      const w = t.threadId ? byThread.get(t.threadId) : undefined;
      return w
        ? {
            ...t,
            sourceId: w.id,
            waiting: true,
            link: w.permalink,
            taskId: w.taskId,
            personId: w.personId ?? null,
            contextId: w.contextId ?? null,
            due: w.due ?? null,
            showIdentity: w.showIdentity ?? false,
            revision: w.revision ?? 0,
          }
        : t;
    }),
  ];
}
