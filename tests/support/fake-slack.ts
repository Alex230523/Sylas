import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Fausse API Web de Slack (lot 20), pour les tests d'intégration et de bout en
 * bout : un espace fictif, Alex (U0ALEX) et deux collègues, trois
 * conversations privées et deux mentions. Les réponses imitent Slack : 200
 * avec `ok: false` pour une erreur, messages du plus récent au plus ancien.
 */
export const FAKE_SLACK_TOKEN = "xoxp-e2e-0000000000-fictif";
export const FAKE_SLACK_ME = "U0ALEX";

type Msg = { ts: string; user?: string; text: string; thread_ts?: string; bot_id?: string; subtype?: string } & {
  reply_count?: number;
  latest_reply?: string;
  files?: { name: string; mimetype: string; size: number }[];
};

const ago = (seconds: number) => (Math.floor(Date.now() / 1000) - seconds).toFixed(6);

export class FakeSlack {
  url = "";
  /** Méthodes appelées, dans l'ordre (pour vérifier la lecture seule). */
  readonly calls: string[] = [];
  readonly users: Record<string, string> = { U0ALEX: "Alex", U0LEA: "Léa Témoin", U0MAX: "Max Essai" };
  readonly conversations: { id: string; user: string; priority: number }[] = [
    { id: "D0LEA", user: "U0LEA", priority: 0.9 },
    { id: "D0MAX", user: "U0MAX", priority: 0.5 },
    { id: "D0BOT", user: "USLACKBOT", priority: 0.1 },
  ];
  readonly history: Record<string, Msg[]> = {
    D0LEA: [
      { ts: ago(3600), user: "U0LEA", text: "Tu viens samedi au match ? <https://club.example.test/match|le programme>" },
      { ts: ago(7200), user: "U0LEA", text: "Coucou !" },
      { ts: ago(86_400), user: "U0ALEX", text: "Avec plaisir" },
    ],
    D0MAX: [
      { ts: ago(1800), user: "U0ALEX", text: "Merci !" },
      { ts: ago(3600), user: "U0MAX", text: "Voici le devis" },
    ],
    D0BOT: [{ ts: ago(600), bot_id: "B1", text: "Rappel automatique" }],
    C0GEN: [],
    C0PRJ: [],
  };
  readonly mentions: (Msg & { channel: { id: string; name: string } })[] = [
    { ts: ago(10_800), user: "U0LEA", text: "<@U0ALEX> tu peux relire le budget ?", channel: { id: "C0GEN", name: "general" } },
    {
      ts: ago(18_000),
      user: "U0MAX",
      text: "<@U0ALEX> on valide ?",
      thread_ts: ago(18_000),
      channel: { id: "C0PRJ", name: "projet" },
    },
  ];
  readonly threads: Record<string, Msg[]> = {};
  /** Canaux dont Alex est membre (V7, 18A), et le dernier message qu'il y a lu. Sans la portée, Slack refuse la liste. */
  readonly channels: { id: string; name: string; is_private?: boolean }[] = [];
  readonly lastRead: Record<string, string> = {};
  readonly scopes = new Set<string>();
  /** Méthodes qui répondent « trop de demandes » (429). */
  readonly busy = new Set<string>();
  /** Paramètres de chaque appel, à côté de `calls`. */
  readonly asked: { method: string; channel: string | null }[] = [];
  private server: Server | null = null;

  constructor() {
    // Alex a répondu dans le fil de la mention de #projet : elle n'attend plus rien.
    const thread = this.mentions[1]!;
    this.threads[`C0PRJ:${thread.thread_ts}`] = [thread, { ts: ago(14_000), user: "U0ALEX", text: "Oui", thread_ts: thread.thread_ts }];
  }

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const method = url.pathname.replace(/^\/api\//, "").replace(/^\//, "");
      this.calls.push(method);
      this.asked.push({ method, channel: url.searchParams.get("channel") });
      if (this.busy.has(method)) {
        res.writeHead(429, { "retry-after": "0" });
        return res.end();
      }
      const send = (body: unknown) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${FAKE_SLACK_TOKEN}`) return send({ ok: false, error: "invalid_auth" });
      const q = url.searchParams;
      switch (method) {
        case "auth.test":
          return send({ ok: true, url: "https://espace-essai.slack.example.test/", team: "Espace d'essai", user_id: FAKE_SLACK_ME });
        case "conversations.list":
          return send({ ok: true, channels: this.conversations.map((c) => ({ ...c, is_im: true, is_user_deleted: false })) });
        case "conversations.history": {
          const oldest = Number(q.get("oldest") ?? 0);
          const latest = Number(q.get("latest") ?? Infinity);
          const all = this.history[q.get("channel") ?? ""];
          if (!all) return send({ ok: false, error: "channel_not_found" });
          const wanted = all.filter((m) => Number(m.ts) >= oldest && Number(m.ts) < latest);
          const limit = Number(q.get("limit") ?? 100);
          return send({ ok: true, messages: wanted.slice(0, limit), has_more: wanted.length > limit });
        }
        case "users.conversations": {
          const hidden = q.get("types") === "private_channel";
          if (!this.scopes.has(hidden ? "groups:read" : "channels:read")) return send({ ok: false, error: "missing_scope" });
          return send({ ok: true, channels: this.channels.filter((c) => Boolean(c.is_private) === hidden) });
        }
        case "conversations.info":
          return send({ ok: true, channel: { id: q.get("channel"), last_read: this.lastRead[q.get("channel") ?? ""] } });
        case "users.list":
          return send({ ok: true, members: Object.entries(this.users).map(([id, name]) => ({ id, name, real_name: name })) });
        case "conversations.replies":
          return send({
            ok: true,
            messages: (this.threads[`${q.get("channel")}:${q.get("ts")}`] ?? []).filter(
              (m) => Number(m.ts) >= Number(q.get("oldest") ?? 0),
            ),
          });
        case "search.messages":
          if (q.get("query") !== `<@${FAKE_SLACK_ME}>`) return send({ ok: true, messages: { matches: [] } });
          return send({
            ok: true,
            messages: {
              matches: this.mentions.map((m) => ({
                ...m,
                type: "message",
                permalink: `https://espace-essai.slack.example.test/archives/${m.channel.id}/p${m.ts.replace(".", "")}`,
              })),
            },
          });
        case "users.info": {
          const name = this.users[q.get("user") ?? ""];
          return name
            ? send({ ok: true, user: { name: name.toLowerCase(), real_name: name, profile: { display_name: "" } } })
            : send({ ok: false, error: "user_not_found" });
        }
        default:
          return send({ ok: false, error: "unknown_method" });
      }
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/api`;
    return this;
  }

  /** Alex répond dans une conversation privée, depuis Slack. */
  replyFromSlack(channel: string, text: string) {
    this.history[channel]!.unshift({ ts: ago(0), user: FAKE_SLACK_ME, text });
  }

  /** Quelqu'un répond dans le fil d'un message : absent de l'historique, annoncé par le message d'origine. */
  replyInThread(channel: string, root: string, user: string, text: string, secondsAgo = 0) {
    const parent = this.history[channel]!.find((m) => m.ts === root)!;
    const ts = ago(secondsAgo);
    const replies = (this.threads[`${channel}:${root}`] ??= [parent]);
    replies.push({ ts, user, text, thread_ts: root });
    Object.assign(parent, { thread_ts: root, reply_count: replies.length - 1, latest_reply: ts });
  }

  /** Quelqu'un écrit à Alex. */
  receive(channel: string, user: string, text: string) {
    this.history[channel]!.unshift({ ts: ago(0), user, text });
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}
