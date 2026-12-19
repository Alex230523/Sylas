import { notificationIdentity } from "../domains/messages/links";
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
import { createSlackApi, SLACK_API, type SlackApi } from "./slack/api";
import type { ConnectorDefinition } from "./types";

/**
 * Connecteur « Slack » (lot 20), en lecture seule, toutes les 10 minutes :
 * relève les messages privés restés sans réponse (les 30 conversations les
 * plus actives) et les mentions des 14 derniers jours auxquelles Alex n'a pas
 * répondu, pour « Qui attend quoi ». Rien n'est envoyé à une IA.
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

/** Ce qui attend Alex, relevé dans Slack (pur : l'API est passée en paramètre). */
export async function collectSlackWaiting(api: SlackApi, config: Config, now: Date): Promise<WaitingFound[]> {
  const me = config.userId;
  const oldest = String(Math.floor(now.getTime() / 1000) - SLACK_WINDOW_DAYS * 86_400);
  const found: WaitingFound[] = [];

  const conversations = await api.directConversations(CONVERSATIONS);
  const dms = await mapLimit(conversations, 3, async (c) => {
    const pending = pendingInConversation(await api.history(c.id, { oldest, limit: 20 }), me);
    const latest = pending[0];
    if (!latest?.user) return null;
    const author = await api.userName(latest.user);
    return {
      id: `dm:${c.id}`,
      kind: "dm" as const,
      channelId: c.id,
      place: c.mpim ? `Groupe privé${c.name ? ` (${c.name.replace(/^mpdm-|--?\d+$/g, "").replace(/--/g, ", ")})` : ""}` : author,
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
      const found = await collectSlackWaiting(api, ctx.config, now);
      const counts = await applySlackWaiting(ctx.client, ctx.connectorId, found, `connector:${ctx.connectorId}`);
      const digest = slackDigest(
        ctx.cursor,
        found.map((f) => f.messageTs),
        now,
      );
      if (digest.notification) {
        const fresh = found.filter((f) => Number(f.messageTs) > Number(ctx.cursor));
        const identity = fresh.length === 1 && fresh[0]?.kind === "dm" ? await notificationIdentity(ctx.client, fresh[0].id) : null;
        await notify(ctx.client, { ...digest.notification, body: identity || digest.notification.body });
      }
      return { cursor: digest.cursor, counts: { created: counts.waiting, updated: counts.answered } };
    },
  };
}

export const slack = slackConnector();
