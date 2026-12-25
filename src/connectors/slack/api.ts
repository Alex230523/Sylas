import { z } from "zod";
import { ConnectorAuthError } from "../types";

/**
 * Client de l'API Web de Slack (lot 20), avec le jeton UTILISATEUR (xoxp-)
 * d'une application interne qu'Alex crée dans son propre espace : elle garde
 * les limites normales (une application distribuée hors de la place de marché
 * est limitée à une requête par minute depuis mai 2025, pas une application
 * interne). Lecture seule : SYLAS n'écrit jamais dans Slack.
 *
 * Slack répond 200 même en cas d'erreur (`ok: false`) : un jeton refusé ou
 * révoqué devient `ConnectorAuthError` (« à réautoriser ») ; 429 est attendu
 * puis réessayé une fois, selon `Retry-After`.
 */
export const SLACK_API = "https://slack.com/api";
const AUTH_ERRORS = new Set(["invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive", "missing_scope"]);
const TIMEOUT_MS = 15_000;

export class SlackApiError extends Error {
  constructor(readonly code: string) {
    super(`Slack a refusé la demande (${code})`);
    this.name = "SlackApiError";
  }
}

export type SlackMessage = { ts: string; user: string | null; text: string; threadTs: string | null; bot: boolean } & {
  /** Fil de réponses ouvert par ce message : combien, et l'heure de la dernière (16A). */
  replies?: number;
  latestReply?: string | null;
  editedTs?: string | null;
  /** Fichiers décrits par Slack ; SYLAS n'en télécharge aucun. */
  files?: { name: string | null; mime: string | null; size: number | null }[];
};

export type SlackApi = {
  authTest(): Promise<{ userId: string; team: string; url: string }>;
  directConversations(limit: number): Promise<{ id: string; user: string | null; mpim: boolean; name: string | null }[]>;
  history(channel: string, options: { oldest?: string; limit: number }): Promise<SlackMessage[]>;
  /** Une page d'historique plus ancienne que `latest` (rattrapage des archives). */
  historyBefore(channel: string, options: { latest: string; limit: number }): Promise<{ messages: SlackMessage[]; hasMore: boolean }>;
  replies(channel: string, threadTs: string, limit: number, oldest?: string | null): Promise<SlackMessage[]>;
  searchMentions(userId: string, count: number): Promise<(SlackMessage & { channel: string; channelName: string; permalink: string })[]>;
  userName(userId: string): Promise<string>;
};

const messageSchema = z.object({
  ts: z.string(),
  user: z.string().optional(),
  text: z.string().default(""),
  thread_ts: z.string().optional(),
  bot_id: z.string().optional(),
  subtype: z.string().optional(),
  reply_count: z.number().int().nonnegative().optional(),
  latest_reply: z.string().optional(),
  edited: z.object({ ts: z.string() }).optional(),
  // Un fichier mal décrit n'empêche jamais de lire le message.
  files: z
    .array(z.object({ name: z.string().nullish(), mimetype: z.string().nullish(), size: z.number().int().nonnegative().nullish() }))
    .optional()
    .catch(undefined),
});

function toMessage(m: z.infer<typeof messageSchema>): SlackMessage {
  return {
    ts: m.ts,
    user: m.user ?? null,
    text: m.text,
    threadTs: m.thread_ts ?? null,
    bot: Boolean(m.bot_id) || m.subtype === "bot_message",
    replies: m.reply_count ?? 0,
    latestReply: m.latest_reply ?? null,
    editedTs: m.edited?.ts ?? null,
    files: (m.files ?? []).map((f) => ({ name: f.name ?? null, mime: f.mimetype ?? null, size: f.size ?? null })),
  };
}

export function createSlackApi(options: {
  token: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}): SlackApi {
  const base = (options.baseUrl ?? SLACK_API).replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  // Le robot de Slack a un identifiant fixe, que `users.info` ne décrit pas toujours.
  const names = new Map<string, string>([["USLACKBOT", "Slackbot"]]);

  async function call<T>(method: string, params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        const signals = [AbortSignal.timeout(TIMEOUT_MS), options.signal].filter((s): s is AbortSignal => Boolean(s));
        response = await doFetch(`${base}/${method}?${new URLSearchParams(params)}`, {
          headers: { authorization: `Bearer ${options.token}`, accept: "application/json" },
          signal: AbortSignal.any(signals),
          redirect: "error",
        });
      } catch {
        throw new Error("Slack ne répond pas (réseau)");
      }
      if (response.status === 429 && attempt === 0) {
        await sleep(Math.min(Number(response.headers.get("retry-after") ?? 5), 30) * 1000);
        continue;
      }
      if (!response.ok) throw new Error(`Slack a répondu HTTP ${response.status}`);
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!body?.ok) {
        const code = typeof body?.error === "string" ? body.error : "réponse illisible";
        if (AUTH_ERRORS.has(code)) {
          throw new ConnectorAuthError(
            code === "missing_scope"
              ? "le jeton Slack n'a pas toutes les autorisations : refais l'étape 2 du runbook « brancher Slack »"
              : `jeton Slack refusé (${code}) : colle un nouveau jeton dans Réglages › Messages`,
          );
        }
        throw new SlackApiError(code);
      }
      return schema.parse(body);
    }
  }

  return {
    async authTest() {
      const data = await call("auth.test", {}, z.object({ user_id: z.string(), team: z.string(), url: z.string() }));
      return { userId: data.user_id, team: data.team, url: data.url };
    },
    async directConversations(limit) {
      const data = await call(
        "conversations.list",
        { types: "im,mpim", exclude_archived: "true", limit: String(Math.min(limit * 2, 200)) },
        z.object({
          channels: z
            .array(
              z.object({
                id: z.string(),
                user: z.string().optional(),
                is_mpim: z.boolean().optional(),
                name: z.string().optional(),
                is_user_deleted: z.boolean().optional(),
                priority: z.number().optional(),
              }),
            )
            .default([]),
        }),
      );
      // Slack classe les conversations privées par « priorité » (les plus fréquentes d'abord) quand il la donne.
      return data.channels
        .filter((c) => !c.is_user_deleted)
        .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
        .slice(0, limit)
        .map((c) => ({ id: c.id, user: c.user ?? null, mpim: Boolean(c.is_mpim), name: c.name ?? null }));
    },
    async history(channel, { oldest, limit }) {
      const data = await call(
        "conversations.history",
        { channel, limit: String(limit), ...(oldest ? { oldest } : {}) },
        z.object({ messages: z.array(messageSchema).default([]) }),
      );
      return data.messages.map(toMessage);
    },
    async historyBefore(channel, { latest, limit }) {
      const data = await call(
        "conversations.history",
        { channel, limit: String(limit), latest, inclusive: "false" },
        z.object({ messages: z.array(messageSchema).default([]), has_more: z.boolean().default(false) }),
      );
      return { messages: data.messages.map(toMessage), hasMore: data.has_more };
    },
    async replies(channel, threadTs, limit, oldest) {
      const data = await call(
        "conversations.replies",
        { channel, ts: threadTs, limit: String(limit), ...(oldest ? { oldest } : {}) },
        z.object({ messages: z.array(messageSchema).default([]) }),
      );
      return data.messages.map(toMessage);
    },
    async searchMentions(userId, count) {
      const data = await call(
        "search.messages",
        { query: `<@${userId}>`, sort: "timestamp", sort_dir: "desc", count: String(count) },
        z.object({
          messages: z
            .object({
              matches: z
                .array(
                  messageSchema.extend({
                    channel: z.object({ id: z.string(), name: z.string().default("") }),
                    permalink: z.string(),
                  }),
                )
                .default([]),
            })
            .default({ matches: [] }),
        }),
      );
      return data.messages.matches.map((m) => ({
        ...toMessage(m),
        channel: m.channel.id,
        channelName: m.channel.name,
        permalink: m.permalink,
      }));
    },
    async userName(userId) {
      const known = names.get(userId);
      if (known) return known;
      let name = userId;
      try {
        const data = await call(
          "users.info",
          { user: userId },
          z.object({
            user: z.object({
              name: z.string(),
              real_name: z.string().optional(),
              profile: z.object({ display_name: z.string().optional(), real_name: z.string().optional() }).optional(),
            }),
          }),
        );
        name = data.user.profile?.display_name || data.user.real_name || data.user.profile?.real_name || data.user.name;
      } catch (error) {
        if (error instanceof ConnectorAuthError) throw error;
      }
      names.set(userId, name.slice(0, 200));
      return name.slice(0, 200);
    },
  };
}
