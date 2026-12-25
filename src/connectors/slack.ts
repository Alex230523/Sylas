import { notificationIdentity } from "../domains/messages/links";
import { slackAlertAllowed } from "../domains/messages/alerts";
import { slackDigest } from "../domains/messages/digest";
import { notify } from "../lib/notifications/notifications";
import { z } from "zod";
import {
  applySlackWaiting,
  mentionAnswered,
  pendingInConversation,
  slackExcerpt,
  slackPermalink,
  type WaitingFound,
} from "../domains/mail/slack";
import { mapLimit } from "./http-json";
import { createSlackApi, SLACK_API, SlackApiError, type SlackApi, type SlackMessage } from "./slack/api";
import type { ConnectorDefinition, SyncContext } from "./types";
import { slackText } from "../domains/messages/slack";
import { linkSlackThreads, staleSlackThreads } from "../domains/messages/slack-threads";
import { ingestThreads, threadHistory, type IncomingEntry, type EntryMedia, type IngestResult } from "../domains/messages/threads";
import type { Keyring } from "../lib/crypto/field-encryption";

/**
 * Connecteur « Slack » (lot 20), en lecture seule, toutes les 10 minutes :
 * relève les messages privés restés sans réponse (les 30 conversations les
 * plus actives) et les mentions des 14 derniers jours auxquelles Alex n'a pas
 * répondu, pour « À traiter ». Rien n'est envoyé à une IA.
 *
 * Coût en requêtes par passage : une liste, une lecture par conversation,
 * une recherche, une lecture par mention — sous les limites d'une application
 * interne (20 à 50 par minute selon la méthode), trois à la fois au plus.
 */
export const slackConfigSchema = z.object({
  apiUrl: z.url().default(SLACK_API),
  teamUrl: z.url().refine((u) => u.startsWith("https://"), "adresse de l'espace Slack en https"),
  team: z.string().min(1).max(200),
  userId: z.string().regex(/^[UW][A-Z0-9]+$/),
});
export const slackSecretsSchema = z.object({ token: z.string().regex(/^xoxp-[A-Za-z0-9-]+$/, "jeton utilisateur Slack (xoxp-…)") });

type Config = z.infer<typeof slackConfigSchema>;
type Secrets = z.infer<typeof slackSecretsSchema>;

export const SLACK_WINDOW_DAYS = 14;
const CONVERSATIONS = 30;
const MENTIONS = 20;

export type SlackDeps = { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => Date };

export type SlackConversationRead = {
  id: string;
  kind: "direct" | "group";
  title: string | null;
  messages: SlackMessage[];
};

/**
 * Ce qui attend Alex, relevé dans Slack (pur : l'API est passée en paramètre). `read` reçoit chaque
 * conversation lue en passant, pour la garder durablement (V7, MSG2) sans requête de plus.
 */
export async function collectSlackWaiting(
  api: SlackApi,
  config: Config,
  now: Date,
  read?: (conversation: SlackConversationRead) => void,
): Promise<WaitingFound[]> {
  const me = config.userId;
  const oldest = String(Math.floor(now.getTime() / 1000) - SLACK_WINDOW_DAYS * 86_400);
  const found: WaitingFound[] = [];

  const conversations = await api.directConversations(CONVERSATIONS);
  const dms = await mapLimit(conversations, 3, async (c) => {
    const history = await api.history(c.id, { oldest, limit: 20 });
    read?.({
      id: c.id,
      kind: c.mpim ? "group" : "direct",
      title: c.mpim ? mpimTitle(c.name) : c.user ? await api.userName(c.user) : null,
      messages: history,
    });
    const pending = pendingInConversation(history, me);
    const latest = pending[0];
    if (!latest?.user) return null;
    const author = await api.userName(latest.user);
    return {
      id: `dm:${c.id}`,
      kind: "dm" as const,
      channelId: c.id,
      place: c.mpim ? `Groupe privé${c.name ? ` (${mpimTitle(c.name)})` : ""}` : author,
      author,
      excerpt: slackExcerpt(latest.text),
      messages: pending.length,
      permalink: slackPermalink(config.teamUrl, c.id, latest.ts),
      messageTs: latest.ts,
      receivedAt: new Date(Number(latest.ts) * 1000),
    };
  });
  found.push(...dms.filter((d): d is NonNullable<typeof d> => d !== null));

  // Les mentions dans un message privé sont déjà comptées avec leur conversation (identifiant en D…).
  const mentions = (await api.searchMentions(me, MENTIONS)).filter(
    (m) => Number(m.ts) >= Number(oldest) && m.user !== me && !m.bot && !m.channel.startsWith("D"),
  );
  const open = await mapLimit(mentions, 3, async (m) => {
    const later = m.threadTs ? await api.replies(m.channel, m.threadTs, 100) : await api.history(m.channel, { oldest: m.ts, limit: 100 });
    if (mentionAnswered(m, later, me)) return null;
    return {
      id: `mention:${m.channel}:${m.ts}`,
      kind: "mention" as const,
      channelId: m.channel,
      place: m.channelName ? `#${m.channelName}` : "un canal",
      author: m.user ? await api.userName(m.user) : "quelqu'un",
      excerpt: slackExcerpt(m.text),
      messages: 1,
      permalink: /^https:\/\//.test(m.permalink) ? m.permalink : slackPermalink(config.teamUrl, m.channel, m.ts),
      messageTs: m.ts,
      receivedAt: new Date(Number(m.ts) * 1000),
    };
  });
  found.push(...open.filter((o): o is NonNullable<typeof o> => o !== null));
  return found;
}

function mpimTitle(name: string | null): string | null {
  return name ? name.replace(/^mpdm-|--?\d+$/g, "").replace(/--/g, ", ") : null;
}

/** Au plus deux conversations rattrapées par passage, une page chacune : sous les limites de Slack. */
const ARCHIVE_CONVERSATIONS = 2;
const ARCHIVE_PAGE = 100;

/** Fils de réponses relus par passage : les conversations récentes, puis les pages d'archives. */
const THREADS_RECENT = 5;
const THREADS_ARCHIVE = 10;

const mediaOf = (f: NonNullable<SlackMessage["files"]>[number]): EntryMedia => ({
  type: f.mime?.startsWith("image/") ? "image" : f.mime?.startsWith("video/") ? "video" : f.mime?.startsWith("audio/") ? "audio" : "file",
  ...(f.name ? { name: f.name.slice(0, 300) } : {}),
  ...(f.mime ? { mime: f.mime.slice(0, 120) } : {}),
  ...(f.size !== null ? { size: f.size } : {}),
});

/** Un message Slack devenu message durable : sens d'après l'utilisateur, ordre d'après `ts`. */
async function toEntry(api: SlackApi, me: string, chat: string, m: SlackMessage): Promise<IncomingEntry> {
  const root = m.threadTs && m.threadTs !== m.ts ? m.threadTs : undefined;
  const media = (m.files ?? []).slice(0, 20).map(mediaOf);
  return {
    chat,
    id: m.ts,
    outgoing: m.user === me,
    sender: m.user ? await api.userName(m.user) : m.bot ? "Robot" : undefined,
    timestamp: new Date(Number(m.ts) * 1000).toISOString(),
    sortKey: m.ts,
    text: slackText(m.text),
    kind: media.length ? "media" : "text",
    media,
    edited: m.editedTs ? new Date(Number(m.editedTs) * 1000).toISOString() : undefined,
    replyTo: root,
    threadRoot: root,
  };
}

/**
 * Garde durablement les conversations privées lues pendant le passage (les deux sens), puis remonte
 * l'historique de deux conversations d'une page. Rien n'est notifié : ce qui attend une réponse
 * l'est déjà par `slack_waiting`.
 */
export async function keepSlackConversations(
  ctx: { client: SyncContext<Config, Secrets>["client"]; keyring: Keyring; connectorId: string },
  api: SlackApi,
  config: Config,
  read: readonly SlackConversationRead[],
): Promise<IngestResult> {
  const me = config.userId;
  const account = `${config.teamUrl}|${me}`;
  const base = { source: "slack" as const, platform: "Slack" as const, account, archiveComplete: false };
  const actor = `connector:${ctx.connectorId}` as const;
  const chats = read.map((c) => ({ id: c.id, kind: c.kind, title: c.title ?? undefined }));
  const entries: IncomingEntry[] = [];
  for (const c of read) for (const m of c.messages) entries.push(await toEntry(api, me, c.id, m));
  const total = await ingestThreads(ctx.client, ctx.keyring, { ...base, backfill: false, chats, entries }, actor);

  // Les réponses d'un fil ne sont pas dans l'historique d'une conversation : on relit les fils qui ont du nouveau (16A).
  const keepReplies = async (from: { chat: string; messages: readonly SlackMessage[] }[], limit: number) => {
    const roots = from.flatMap(({ chat, messages }) =>
      messages.flatMap((m) => (m.replies && m.latestReply ? [{ chat, root: m.ts, latestReply: m.latestReply }] : [])),
    );
    for (const t of (await staleSlackThreads(ctx.client, ctx.keyring, roots)).slice(0, limit)) {
      let found: SlackMessage[];
      try {
        found = await api.replies(t.chat, t.root, 200, t.since);
      } catch (error) {
        // Un fil effacé ou refusé n'arrête pas la relève ; un jeton refusé, si.
        if (error instanceof SlackApiError) continue;
        throw error;
      }
      const replies: IncomingEntry[] = [];
      for (const m of found) if (m.ts !== t.root) replies.push(await toEntry(api, me, t.chat, m));
      const result = await ingestThreads(ctx.client, ctx.keyring, { ...base, backfill: false, chats: [], entries: replies }, actor);
      total.created += result.created;
      total.updated += result.updated;
    }
  };
  await keepReplies(
    read.map((c) => ({ chat: c.id, messages: c.messages })),
    THREADS_RECENT,
  );

  const history = await threadHistory(
    ctx.client,
    ctx.keyring,
    "slack",
    account,
    read.map((c) => c.id),
  );
  const targets = read.filter((c) => {
    const state = history.get(c.id);
    return state && !state.complete && !state.excluded && state.oldest;
  });
  for (const c of targets.slice(0, ARCHIVE_CONVERSATIONS)) {
    const oldest = history.get(c.id)!.oldest!;
    const latest = (oldest.getTime() / 1000).toFixed(6);
    const page = await api.historyBefore(c.id, { latest, limit: ARCHIVE_PAGE });
    const older: IncomingEntry[] = [];
    for (const m of page.messages) older.push(await toEntry(api, me, c.id, m));
    const result = await ingestThreads(
      ctx.client,
      ctx.keyring,
      { ...base, backfill: true, chats: [chats.find((x) => x.id === c.id)!], entries: older, completeChats: page.hasMore ? [] : [c.id] },
      actor,
    );
    total.created += result.created;
    total.updated += result.updated;
    await keepReplies([{ chat: c.id, messages: page.messages }], THREADS_ARCHIVE);
  }
  return total;
}

export function slackConnector(deps: SlackDeps = {}): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "slack",
    // Slack appartient au module Messages (19/12/2026) : couper Messages arrête aussi sa relève.
    module: "messages",
    label: "Slack",
    description: "Messages privés et mentions qui attendent une réponse d'Alex, en lecture seule.",
    configSchema: slackConfigSchema,
    secretsSchema: slackSecretsSchema,
    defaultIntervalMinutes: 10,
    async sync(ctx) {
      const api = createSlackApi({
        token: ctx.secrets.token,
        baseUrl: ctx.config.apiUrl,
        fetch: deps.fetch,
        sleep: deps.sleep,
        signal: ctx.signal,
      });
      const now = deps.now?.() ?? new Date();
      const read: SlackConversationRead[] = [];
      const found = await collectSlackWaiting(api, ctx.config, now, (c) => read.push(c));
      await keepSlackConversations(ctx, api, ctx.config, read);
      const counts = await applySlackWaiting(ctx.client, ctx.connectorId, found, `connector:${ctx.connectorId}`);
      await linkSlackThreads(ctx.client, ctx.keyring, ctx.connectorId);
      const digest = slackDigest(
        ctx.cursor,
        found.map((f) => f.messageTs),
        now,
      );
      if (digest.notification) {
        const fresh = found.filter((f) => Number(f.messageTs) > Number(ctx.cursor));
        const identity = fresh.length === 1 && fresh[0]?.kind === "dm" ? await notificationIdentity(ctx.client, fresh[0].id) : null;
        // 09E : au moins un échange nouveau doit être autorisé à alerter ; les autres restent dans Messages.
        if (
          await slackAlertAllowed(
            ctx.client,
            fresh.map((f) => f.id),
            now,
          )
        )
          await notify(ctx.client, { ...digest.notification, body: identity || digest.notification.body });
      }
      return { cursor: digest.cursor, counts: { created: counts.waiting, updated: counts.answered } };
    },
  };
}

export const slack = slackConnector();
