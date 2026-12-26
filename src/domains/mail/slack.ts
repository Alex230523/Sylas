import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createTask } from "../tasks/tasks";

/**
 * Ce qui attend Alex dans Slack (lot 20) : un message privé resté sans
 * réponse, une mention à laquelle il n'a pas répondu. Le connecteur
 * (src/connectors/slack.ts) relève la liste à chaque passage ; ici on la
 * range, on la montre dans « À traiter », et Alex en fait une tâche ou
 * l'ignore. Rien n'est jamais écrit dans Slack.
 *
 * Un message privé compte une ligne par conversation (« Léa t'a écrit, 3
 * messages ») ; une mention, une ligne par message.
 */
export type WaitingFound = {
  id: string;
  kind: "dm" | "mention";
  channelId: string;
  place: string;
  author: string;
  excerpt: string;
  messages: number;
  permalink: string;
  messageTs: string;
  receivedAt: Date;
};

export type SlackWaiting = {
  id: string;
  kind: "dm" | "mention";
  place: string;
  author: string;
  excerpt: string;
  messages: number;
  permalink: string;
  receivedAt: Date;
  taskId: string | null;
  personId?: string | null;
  contextId?: string | null;
  due?: string | null;
  showIdentity?: boolean;
  revision?: number;
  /** Sa conversation gardée, pour un message privé (V7, 16A). */
  threadId?: string | null;
  /** Le canal gardé d'une mention, et son message quand il y est (18A). Elle garde sa propre ligne. */
  inChannel?: { threadId: string; entryId: string | null; private: boolean } | null;
};

export { type SlackMessageLite, slackExcerpt, pendingInConversation, mentionAnswered, slackPermalink } from "../messages/slack";

export async function countSlackWaiting(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM slack_waiting w JOIN connectors c ON c.id=w.connector_id AND c.enabled
      LEFT JOIN message_threads t ON t.id=w.thread_id WHERE w.status='waiting' AND t.excluded_at IS NULL`,
  );
  return rows[0]?.total ?? 0;
}
/**
 * Range la liste relevée par le connecteur. Une ligne ignorée le reste tant
 * qu'aucun message plus récent n'arrive ; ce qui n'est plus relevé a reçu sa
 * réponse dans Slack. Rien n'est supprimé : la tâche créée garde son lien.
 */
export async function applySlackWaiting(
  db: Queryable,
  connectorId: string,
  found: readonly WaitingFound[],
  actor: Actor,
): Promise<{ waiting: number; answered: number }> {
  return withTransaction(db, async (client) => {
    let waiting = 0;
    for (const f of found) {
      const result = await client.query<{ status: string }>(
        `INSERT INTO slack_waiting (id, connector_id, kind, channel_id, place, author, excerpt, messages, permalink, message_ts, received_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET
           place = EXCLUDED.place, author = EXCLUDED.author, excerpt = EXCLUDED.excerpt, messages = EXCLUDED.messages,
           permalink = EXCLUDED.permalink, received_at = EXCLUDED.received_at,
           reply_due=CASE WHEN slack_waiting.status<>'waiting' AND slack_waiting.message_ts::numeric < EXCLUDED.message_ts::numeric THEN NULL ELSE slack_waiting.reply_due END,
link_revision=slack_waiting.link_revision+CASE WHEN slack_waiting.message_ts<>EXCLUDED.message_ts THEN 1 ELSE 0 END,
status = CASE
             WHEN slack_waiting.status = 'dismissed' AND slack_waiting.message_ts::numeric >= EXCLUDED.message_ts::numeric THEN 'dismissed'
             ELSE 'waiting' END,
           message_ts = EXCLUDED.message_ts
         RETURNING status`,
        [
          f.id,
          connectorId,
          f.kind,
          f.channelId,
          f.place.slice(0, 200) || "Slack",
          f.author.slice(0, 200) || "quelqu'un",
          f.excerpt.slice(0, 300),
          Math.max(1, f.messages),
          f.permalink,
          f.messageTs,
          f.receivedAt,
        ],
      );
      if (result.rows[0]?.status === "waiting") waiting++;
    }
    const answered = await client.query(
      `UPDATE slack_waiting SET status = 'answered' WHERE connector_id = $1 AND status = 'waiting' AND NOT (id = ANY($2::text[]))`,
      [connectorId, found.map((f) => f.id)],
    );
    const counts = { waiting, answered: answered.rowCount ?? 0 };
    if (found.length || counts.answered) await emitEvent(client, { type: "slack.waiting_synced", actor, payload: counts });
    return counts;
  });
}

export async function listSlackWaiting(db: Queryable, options: { limit?: number } = {}): Promise<SlackWaiting[]> {
  const { rows } = await db.query<SlackWaiting>(
    `SELECT w.id, w.kind, w.place, w.author,
            CASE WHEN t.private_mode THEN 'Conversation privée' ELSE w.excerpt END AS excerpt, w.messages, w.permalink, w.received_at AS "receivedAt", w.task_id AS "taskId",w.person_id AS "personId",w.context_id AS "contextId",w.reply_due::text AS due,w.show_identity AS "showIdentity",w.link_revision AS revision,
            CASE WHEN w.kind = 'dm' THEN w.thread_id END AS "threadId",
            CASE WHEN w.kind = 'mention' AND w.thread_id IS NOT NULL THEN json_build_object('threadId', w.thread_id, 'entryId', w.entry_id, 'private', t.private_mode) END AS "inChannel"
       FROM slack_waiting w JOIN connectors c ON c.id = w.connector_id AND c.enabled
       -- Exclue ou privée : la règle de la conversation vaut aussi pour ce qui attend.
       LEFT JOIN message_threads t ON t.id = w.thread_id
      WHERE w.status = 'waiting' AND t.excluded_at IS NULL
      ORDER BY w.received_at DESC
      LIMIT $1`,
    [options.limit ?? 20],
  );
  return rows;
}

async function waitingRow(db: Queryable, id: string) {
  const row = (
    await db.query<{
      kind: "dm" | "mention";
      place: string;
      author: string;
      excerpt: string;
      permalink: string;
      task_id: string | null;
      context_id: string | null;
      due: string | null;
    }>(
      `SELECT kind, place, author, excerpt, permalink, task_id,context_id,reply_due::text AS due FROM slack_waiting WHERE id = $1 AND status = 'waiting' FOR UPDATE`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "ce message Slack n'attend plus rien");
  return row;
}

/** « Ignorer » : la ligne quitte « À traiter » jusqu'au prochain message de la conversation. */
export async function dismissSlackWaiting(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await waitingRow(client, id);
    await client.query(`UPDATE slack_waiting SET status = 'dismissed' WHERE id = $1`, [id]);
    await emitEvent(client, { type: "slack.waiting_changed", actor, payload: { action: "dismissed" } });
  });
}

/** Une tâche « Répondre à … » avec l'extrait et le lien vers Slack ; la ligne la montre ensuite. */
export async function slackWaitingToTask(db: Queryable, id: string, actor: Actor): Promise<{ taskId: string }> {
  return withTransaction(db, async (client) => {
    const row = await waitingRow(client, id);
    if (row.task_id) return { taskId: row.task_id };
    const title = row.kind === "dm" ? `Répondre à ${row.author} (Slack)` : `Répondre à ${row.author} dans ${row.place} (Slack)`;
    const task = await createTask(
      client,
      { contextId: row.context_id, dueOn: row.due, title: title.slice(0, 500), notes: `${row.excerpt}\n\n${row.permalink}`.slice(0, 5000) },
      actor,
    );
    await client.query(`UPDATE slack_waiting SET task_id = $2 WHERE id = $1`, [id, task.id]);
    await emitEvent(client, { type: "slack.waiting_changed", actor, itemId: task.id, payload: { action: "task" } });
    return { taskId: task.id };
  });
}
