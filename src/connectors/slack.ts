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
import {
  createSlackApi,
  SLACK_API,
  SlackApiError,
  SlackScopeError,
  SlackUnavailableError,
  type SlackApi,
  type SlackChannelType,
  type SlackMessage,
} from "./slack/api";
import type { ConnectorDefinition, SyncContext } from "./types";
import { channelTurn, mentionedUsers, slackText } from "../domains/messages/slack";
import { linkSlackMentions, linkSlackThreads, slackTs, staleSlackThreads } from "../domains/messages/slack-threads";
import {
  ingestThreads,
  threadHistory,
  type IncomingEntry,
  type IncomingThread,
  type EntryMedia,
  type IngestResult,
} from "../domains/messages/threads";
import type { Keyring } from "../lib/crypto/field-encryption";

/**
 * Connecteur « Slack » (lot 20), en lecture seule, toutes les 10 minutes :
 * relève les messages privés restés sans réponse (les 30 conversations les
 * plus actives) et les mentions des 14 derniers jours auxquelles Alex n'a pas
 * répondu, pour « À traiter ». Rien n'est envoyé à une IA. Depuis la V7 (18A), garde aussi les canaux
 * dont Alex est membre, dix par passage.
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
  /** Écrit par la relève (18A) : combien de canaux, et les types que le jeton ne permet pas de lister. */
  channels: z.object({ count: z.number().int(), missing: z.array(z.enum(["public_channel", "private_channel"])) }).optional(),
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
      excerpt: slackExcerpt(latest.text, await namesIn(api, latest.text)),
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
      excerpt: slackExcerpt(m.text, await namesIn(api, m.text)),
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

/** Le nom des personnes citées dans un message. */
async function namesIn(api: SlackApi, text: string): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const id of mentionedUsers(text)) {
    const name = await api.userName(id);
    // Un nom introuvable revient en identifiant : « quelqu'un » se lit mieux.
    if (name !== id) names.set(id, name);
  }
  return names;
}

/** Un message Slack devenu message durable : sens d'après l'utilisateur, ordre d'après `ts`. */
async function toEntry(api: SlackApi, me: string, chat: string, m: SlackMessage): Promise<IncomingEntry> {
  const root = m.threadTs && m.threadTs !== m.ts ? m.threadTs : undefined;
  const names = await namesIn(api, m.text);
  const media = (m.files ?? []).slice(0, 20).map(mediaOf);
  return {
    chat,
    id: m.ts,
    outgoing: m.user === me,
    sender: m.user ? await api.userName(m.user) : m.bot ? "Robot" : undefined,
    timestamp: new Date(Number(m.ts) * 1000).toISOString(),
    sortKey: m.ts,
    text: slackText(m.text, names),
    kind: media.length ? "media" : "text",
    media,
    edited: m.editedTs ? new Date(Number(m.editedTs) * 1000).toISOString() : undefined,
    replyTo: root,
    threadRoot: root,
  };
}

type KeepContext = { client: SyncContext<Config, Secrets>["client"]; keyring: Keyring; connectorId: string };

/** Ce que les conversations privées et les canaux ont en commun : ranger, relire les fils de réponses, remonter les archives. */
function keeper(ctx: KeepContext, api: SlackApi, config: Config) {
  const me = config.userId;
  const account = `${config.teamUrl}|${me}`;
  const actor = `connector:${ctx.connectorId}` as const;
  const total: IngestResult = { created: 0, updated: 0, attached: 0, skipped: 0, freshIncoming: 0, freshThreads: new Map() };
  const keep = async (
    chats: IncomingThread[],
    messages: readonly { chat: string; message: SlackMessage }[],
    options: { backfill?: boolean; complete?: string[] } = {},
  ) => {
    const entries: IncomingEntry[] = [];
    for (const m of messages) if (!m.message.system) entries.push(await toEntry(api, me, m.chat, m.message));
    const result = await ingestThreads(
      ctx.client,
      ctx.keyring,
      {
        source: "slack",
        platform: "Slack",
        account,
        archiveComplete: false,
        backfill: options.backfill ?? false,
        chats,
        entries,
        completeChats: options.complete ?? [],
      },
      actor,
    );
    total.created += result.created;
    total.updated += result.updated;
  };
  const history = (ids: string[]) => threadHistory(ctx.client, ctx.keyring, "slack", account, ids);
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
      await keep(
        [],
        found.filter((m) => m.ts !== t.root).map((message) => ({ chat: t.chat, message })),
      );
    }
  };
  /** Une page plus ancienne pour les premières conversations encore incomplètes. */
  const keepArchives = async (chats: IncomingThread[], limit: number) => {
    const states = await history(chats.map((c) => c.id));
    const targets = chats.filter((c) => {
      const state = states.get(c.id);
      return state && !state.complete && !state.excluded && state.oldest;
    });
    for (const chat of targets.slice(0, limit)) {
      const latest = (states.get(chat.id)!.oldest!.getTime() / 1000).toFixed(6);
      const page = await api.historyBefore(chat.id, { latest, limit: ARCHIVE_PAGE });
      await keep(
        [chat],
        page.messages.map((message) => ({ chat: chat.id, message })),
        { backfill: true, complete: page.hasMore ? [] : [chat.id] },
      );
      await keepReplies([{ chat: chat.id, messages: page.messages }], THREADS_ARCHIVE);
    }
  };
  return { total, keep, history, keepReplies, keepArchives };
}

/**
 * Garde durablement les conversations privées lues pendant le passage (les deux sens), puis remonte
 * l'historique de deux conversations d'une page. Rien n'est notifié : ce qui attend une réponse
 * l'est déjà par `slack_waiting`.
 */
export async function keepSlackConversations(
  ctx: KeepContext,
  api: SlackApi,
  config: Config,
  read: readonly SlackConversationRead[],
): Promise<IngestResult> {
  const k = keeper(ctx, api, config);
  const chats = read.map((c) => ({ id: c.id, kind: c.kind, title: c.title ?? undefined }));
  await k.keep(
    chats,
    read.flatMap((c) => c.messages.map((message) => ({ chat: c.id, message }))),
  );
  await k.keepReplies(
    read.map((c) => ({ chat: c.id, messages: c.messages })),
    THREADS_RECENT,
  );
  await k.keepArchives(chats, ARCHIVE_CONVERSATIONS);
  return k.total;
}

/** Canaux lus par passage, chacun son tour ; pages relues au plus pour rejoindre le dernier message gardé. */
const CHANNELS_PER_PASS = 10;
const CHANNEL_PAGE = 100;
const CHANNEL_CATCH_UP_PAGES = 10;
const EVERY_MINUTES = 10;

/**
 * Les canaux dont Alex est membre (V7 MSG3, étape 18A) : tous, sans en rejoindre aucun. Un canal exclu dans SYLAS n'est plus
 * lu du tout. Au premier passage, ce qui précède est de l'histoire, donc lu ; ensuite, le repère suit ce que Slack dit
 * qu'Alex a lu. Aucune alerte : une mention en a déjà une.
 */
export async function keepSlackChannels(
  ctx: KeepContext,
  api: SlackApi,
  config: Config,
  now: Date,
): Promise<{ count: number; missing: SlackChannelType[]; result: IngestResult }> {
  const k = keeper(ctx, api, config);
  const missing: SlackChannelType[] = [];
  const channels = [];
  for (const type of ["public_channel", "private_channel"] as const) {
    const found = await api.memberChannels(type);
    if (found) channels.push(...found);
    else missing.push(type);
  }
  const states = await k.history(channels.map((c) => c.id));
  const turn = channelTurn(
    channels.filter((c) => !states.get(c.id)?.excluded),
    now,
    CHANNELS_PER_PASS,
    EVERY_MINUTES,
  );
  if (turn.length) await api.loadNames();
  const read: { chat: string; messages: SlackMessage[] }[] = [];
  const chats: IncomingThread[] = [];
  for (const c of turn) {
    const state = states.get(c.id);
    const newest = state?.newest ? Number(slackTs(state.newest)) : null;
    try {
      let page = await api.historyBefore(c.id, { limit: CHANNEL_PAGE });
      const messages = [...page.messages];
      // Un canal animé, ou une longue absence : on remonte jusqu'au dernier message gardé, pour ne laisser aucun trou.
      for (let i = 1; newest !== null && page.hasMore && Number(messages.at(-1)?.ts ?? 0) > newest && i < CHANNEL_CATCH_UP_PAGES; i++) {
        page = await api.historyBefore(c.id, { latest: messages.at(-1)!.ts, limit: CHANNEL_PAGE });
        messages.push(...page.messages);
      }
      if (!state && !messages.some((m) => !m.system)) continue;
      const chat: IncomingThread = { id: c.id, kind: "channel", title: `#${c.name}`, readUpTo: (await api.lastRead(c.id)) ?? undefined };
      await k.keep(
        [chat],
        messages.map((message) => ({ chat: c.id, message })),
        { backfill: !state, complete: !state && !page.hasMore ? [c.id] : [] },
      );
      chats.push({ id: chat.id, kind: chat.kind, title: chat.title });
      read.push({ chat: c.id, messages });
    } catch (error) {
      // Un canal quitté ou refusé entre-temps n'arrête pas les autres.
      if (error instanceof SlackApiError || error instanceof SlackScopeError) continue;
      throw error;
    }
  }
  await k.keepReplies(read, THREADS_RECENT);
  await k.keepArchives(chats, ARCHIVE_CONVERSATIONS);
  return { count: channels.length, missing, result: k.total };
}

export function slackConnector(deps: SlackDeps = {}): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "slack",
    // Slack appartient au module Messages (19/12/2026) : couper Messages arrête aussi sa relève.
    module: "messages",
    label: "Slack",
    description: "Conversations privées, canaux et mentions, en lecture seule.",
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
      // Après ce qui attend Alex, et sans pouvoir l'empêcher : Slack qui sature ou une portée absente coupe les canaux seuls.
      try {
        const { count, missing } = await keepSlackChannels(ctx, api, ctx.config, now);
        await ctx.client.query(`UPDATE connectors SET config = config || $2::jsonb WHERE id = $1`, [
          ctx.connectorId,
          JSON.stringify({ channels: { count, missing } }),
        ]);
      } catch (error) {
        if (
          ctx.signal.aborted ||
          !(error instanceof SlackUnavailableError || error instanceof SlackApiError || error instanceof SlackScopeError)
        )
          throw error;
        ctx.logger.warn("canaux Slack non relus", { error: error.message });
      }
      await linkSlackMentions(ctx.client, ctx.keyring, ctx.connectorId);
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
