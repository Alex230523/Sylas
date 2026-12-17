import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createTask } from "../tasks/tasks";

/**
 * Ce qui attend Alex dans Slack (lot 20) : un message privé resté sans
 * réponse, une mention à laquelle il n'a pas répondu. Le connecteur
 * (src/connectors/slack.ts) relève la liste à chaque passage ; ici on la
 * range, on la montre dans « Qui attend quoi », et Alex en fait une tâche ou
 * l'ignore. Rien n'est jamais écrit dans Slack.
 *
 * Un message privé compte une ligne par conversation (« Léa t'a écrit, 3
 * messages ») ; une mention, une ligne par message.
 */
export type SlackMessageLite = { ts: string; user: string | null; bot: boolean; text: string };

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
};

/** Texte lisible d'un message Slack : liens et mentions simplifiés, une ligne, 280 caractères. */
export function slackExcerpt(text: string): string {
  return text
    .replace(/<@[A-Z0-9]+(?:\|([^>]+))?>/g, (_m, name: string | undefined) => `@${name ?? "quelqu'un"}`)
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, "#$1")
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/<!(here|channel|everyone)>/g, "@$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

/**
 * Dans une conversation privée (messages du plus récent au plus ancien), ce
 * qui est arrivé après la dernière réponse d'Alex. Les robots ne comptent pas :
 * un rappel automatique n'attend pas de réponse.
 */
export function pendingInConversation(messages: readonly SlackMessageLite[], me: string): SlackMessageLite[] {
  const pending: SlackMessageLite[] = [];
  for (const m of messages) {
    if (m.user === me) break;
    if (!m.bot && m.user) pending.push(m);
  }
  return pending;
}

/** Une mention est répondue si Alex a écrit après elle, dans son fil ou dans le canal. */
export function mentionAnswered(mention: { ts: string }, later: readonly SlackMessageLite[], me: string): boolean {
  return later.some((m) => m.user === me && Number(m.ts) > Number(mention.ts));
}

/** Lien vers un message dans Slack (adresse de l'espace donnée par Slack, en https). */
export function slackPermalink(teamUrl: string, channelId: string, ts: string): string {
  const base = teamUrl.endsWith("/") ? teamUrl : `${teamUrl}/`;
  return `${base}archives/${channelId}/p${ts.replace(".", "")}`;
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
    `SELECT w.id, w.kind, w.place, w.author, w.excerpt, w.messages, w.permalink, w.received_at AS "receivedAt", w.task_id AS "taskId"
       FROM slack_waiting w JOIN connectors c ON c.id = w.connector_id AND c.enabled
      WHERE w.status = 'waiting'
      ORDER BY w.received_at DESC
      LIMIT $1`,
    [options.limit ?? 20],
  );
  return rows;
}

async function waitingRow(db: Queryable, id: string) {
  const row = (
    await db.query<{ kind: "dm" | "mention"; place: string; author: string; excerpt: string; permalink: string; task_id: string | null }>(
      `SELECT kind, place, author, excerpt, permalink, task_id FROM slack_waiting WHERE id = $1 AND status = 'waiting' FOR UPDATE`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "ce message Slack n'attend plus rien");
  return row;
}

/** « Ignorer » : la ligne quitte « Qui attend quoi » jusqu'au prochain message de la conversation. */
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
      { title: title.slice(0, 500), notes: `${row.excerpt}\n\n${row.permalink}`.slice(0, 5000) },
      actor,
    );
    await client.query(`UPDATE slack_waiting SET task_id = $2 WHERE id = $1`, [id, task.id]);
    await emitEvent(client, { type: "slack.waiting_changed", actor, itemId: task.id, payload: { action: "task" } });
    return { taskId: task.id };
  });
}
