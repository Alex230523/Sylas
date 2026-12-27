import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runConnectorSync } from "@/connectors/runner";
import { slackConnector } from "@/connectors/slack";
import { connectSlack, SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { getConnector } from "@/connectors/store";
import { countSlackWaiting, listSlackWaiting } from "@/domains/mail/slack";
import { slackAlertAllowed } from "@/domains/messages/alerts";
import { fromSlack, fromThread, inView } from "@/domains/messages/inbox";
import { setThreadRead } from "@/domains/messages/reading";
import { buildRecap } from "@/domains/messages/recap";
import { mergeWaiting } from "@/domains/messages/slack-threads";
import { listThreads, setThreadExcluded, setThreadPrivate, threadEntries } from "@/domains/messages/threads";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createLogger } from "@/lib/logger";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_SLACK_TOKEN, FakeSlack } from "../support/fake-slack";

/** Étape 18A (Communication V7, MSG3), contre une fausse API Slack : les canaux dont Alex est membre, en lecture seule. */
let db: TestDatabase;
let slack: FakeSlack;
let clock = Date.now();
const keys = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const sync = async () => {
  // Chaque passage a dix minutes d'écart : le roulement des canaux en dépend.
  clock += 600_000;
  const definition = slackConnector({ now: () => new Date(clock), sleep: async () => {} });
  return runConnectorSync(db.pool, keys, (await getConnector(db.pool, SLACK_CONNECTOR_ID))!, definition, logger, "manual");
};
const ok = async () => expect(await sync()).toMatchObject({ status: "ok" });
const threads = async () => (await listThreads(db.pool, keys, { source: "slack", includeExcluded: true, limit: 200 })).threads;
const channel = async (title: string) => (await threads()).find((t) => t.title === title)!;
const texts = async (title: string) =>
  (await threadEntries(db.pool, keys, (await channel(title)).id, { limit: 100 })).entries.map((e) => e.text);
const access = async () => (await getConnector(db.pool, SLACK_CONNECTOR_ID))!.config.channels;
const mention = async () => (await listSlackWaiting(db.pool)).find((w) => w.kind === "mention")!;
const ago = (seconds: number) => (Math.floor(Date.now() / 1000) - seconds).toFixed(6);

beforeAll(async () => {
  db = await createTestDatabase("slack_canaux");
  slack = await new FakeSlack().start();
  const asked = slack.mentions[0]!;
  slack.history.C0GEN = [
    { ts: ago(5000), user: "U0MAX", text: "Je m'en charge <@U0LEA>, avec <!subteam^S01|@bureau>" },
    { ts: asked.ts, user: "U0LEA", text: asked.text },
    { ts: ago(20_000), user: "U0MAX", text: "<@U0MAX> has joined the channel", subtype: "channel_join" },
    { ts: ago(30_000), user: "U0MAX", text: "Bonjour à tous" },
  ];
  slack.history.C0SEC = [{ ts: ago(4000), user: "U0LEA", text: "Budget fictif du bureau" }];
  slack.history.C0VID = [{ ts: ago(4000), user: "U0LEA", text: "arrivée", subtype: "channel_join" }];
  slack.channels.push({ id: "C0GEN", name: "general" }, { id: "C0VID", name: "vide" }, { id: "C0SEC", name: "bureau", is_private: true });
  await connectSlack(db.pool, keys, { token: FAKE_SLACK_TOKEN }, "owner", {}, { apiUrl: slack.url });
});
afterAll(async () => {
  await slack?.stop();
  await db?.drop();
});

describe("sans les autorisations des canaux", () => {
  it("les messages privés et mentions arrivent comme avant ; l'écran sait ce qui manque", async () => {
    await ok();
    expect((await threads()).map((t) => t.kind)).toEqual(["direct", "direct", "direct"]);
    expect(await access()).toEqual({ count: 0, missing: ["public_channel", "private_channel"] });
    expect((await mention()).inChannel).toBeNull();
  });
  it("une seule des deux suffit pour son type", async () => {
    slack.scopes.add("channels:read");
    await ok();
    expect(await access()).toEqual({ count: 2, missing: ["private_channel"] });
    expect(await channel("#bureau")).toBeUndefined();
  });
});

describe("avec les autorisations", () => {
  it("les canaux s'ouvrent : noms lisibles, sans les arrivées, l'historique déjà lu, un canal vide absent", async () => {
    slack.scopes.add("groups:read");
    await ok();
    expect(await access()).toEqual({ count: 3, missing: [] });
    expect(await texts("#general")).toEqual([
      "Bonjour à tous",
      "@Alex tu peux relire le budget ?",
      "Je m'en charge @Léa Témoin, avec @bureau",
    ]);
    const t = await channel("#general");
    expect(t).toMatchObject({ kind: "channel", unread: 0, historyComplete: true });
    expect(fromThread(t)).toMatchObject({ kind: "group", place: "Canal", excerpt: "Max : Je m'en charge @Léa Témoin, avec @bureau" });
    expect(await channel("#vide")).toBeUndefined();
  });

  it("une mention garde sa ligne et mène à son message ; le canal n'attend rien et n'alerte pas", async () => {
    const m = await mention();
    const t = await channel("#general");
    const entry = (await threadEntries(db.pool, keys, t.id)).entries.find((e) => e.text.includes("relire"))!;
    expect(m).toMatchObject({ threadId: null, inChannel: { threadId: t.id, entryId: entry.id, private: false } });
    const list = mergeWaiting(await listSlackWaiting(db.pool), (await threads()).map(fromThread), fromSlack);
    expect(list.filter((r) => r.threadId === t.id || r.inChannel).map((r) => [r.kind, inView(r, { view: "a-repondre" })])).toEqual([
      ["mention", true],
      ["group", false],
    ]);
    const notified = async () => (await db.pool.query("SELECT 1 FROM notifications")).rowCount;
    const before = await notified();
    slack.receive("C0SEC", "U0LEA", "Rien d'urgent");
    await ok();
    expect(await notified()).toBe(before);
  });

  it("un message nouveau est non lu jusqu'à ce qu'Alex le lise dans Slack ; « non lu » choisi ici tient", async () => {
    expect((await channel("#bureau")).unread).toBe(1);
    slack.lastRead.C0SEC = slack.history.C0SEC![0]!.ts;
    await ok();
    const t = await channel("#bureau");
    expect(t.unread).toBe(0);
    await setThreadRead(db.pool, { threadId: t.id, read: false, origin: "geste" }, "owner");
    await ok();
    expect((await channel("#bureau")).unread).toBeGreaterThan(0);
  });

  it("dans le résumé, le canal n'attend pas de réponse ; sa mention se dit sur sa carte, pas en double", async () => {
    const recap = await buildRecap(db.pool, keys, { period: "24h", slack: await listSlackWaiting(db.pool) });
    const of = (title: string) => recap.cards.filter((c) => c.title === title).map((c) => [c.kind, c.channel, c.mention, c.answered]);
    expect(of("#bureau")).toEqual([["thread", true, false, null]]);
    expect(of("#general")).toEqual([["thread", true, true, false]]);
    expect(recap.cards.some((c) => c.kind === "slack")).toBe(false);
  });

  it("après une longue absence, aucun trou : les pages remontent jusqu'au dernier message gardé", async () => {
    const start = Number(ago(3000));
    for (let i = 0; i < 250; i++) slack.history.C0GEN!.unshift({ ts: (start + i).toFixed(6), user: "U0MAX", text: `Suite ${i}` });
    await ok();
    expect((await channel("#general")).entries).toBe(253);
    await ok();
    expect((await channel("#general")).entries).toBe(253);
  });

  it("Slack saturé : ce qui attend Alex arrive quand même", async () => {
    slack.busy.add("users.conversations");
    slack.receive("D0MAX", "U0MAX", "Encore une question");
    await ok();
    expect((await listSlackWaiting(db.pool)).map((w) => w.author)).toContain("Max Essai");
    expect(await access()).toEqual({ count: 3, missing: [] });
    slack.busy.clear();
  });
});

describe("confidentialité", () => {
  it("canal privé dans SYLAS : sa mention est masquée partout, et ne sonne plus", async () => {
    const t = await channel("#general");
    await setThreadPrivate(db.pool, { id: t.id, value: true }, "owner");
    const m = await mention();
    expect(m).toMatchObject({ excerpt: "Conversation privée", inChannel: { private: true } });
    expect(await slackAlertAllowed(db.pool, [m.id])).toBe(false);
    const recap = await buildRecap(db.pool, keys, { period: "24h", slack: await listSlackWaiting(db.pool) });
    expect(JSON.stringify(recap.cards)).not.toMatch(/relire le budget|Conversation privée|general/);
    await setThreadPrivate(db.pool, { id: t.id, value: false }, "owner");
  });

  it("canal exclu : Slack n'est plus interrogé dessus, même renommé ; sa mention n'attend plus", async () => {
    const t = await channel("#general");
    const waiting = await countSlackWaiting(db.pool);
    await setThreadExcluded(db.pool, { id: t.id, value: true }, "owner");
    expect(await countSlackWaiting(db.pool)).toBe(waiting - 1);
    slack.channels[0]!.name = "annonces";
    slack.receive("C0GEN", "U0MAX", "Après l'exclusion");
    slack.asked.length = 0;
    slack.mentions.splice(0);
    await ok();
    expect(slack.asked.filter((a) => a.channel === "C0GEN")).toEqual([]);
    expect(slack.asked.some((a) => a.channel === "C0SEC")).toBe(true);
    await setThreadExcluded(db.pool, { id: t.id, value: false }, "owner");
    await ok();
    expect(await texts("#annonces")).toContain("Après l'exclusion");
  });

  it("canal quitté : plus lu, mais gardé ; rien n'est jamais écrit dans Slack", async () => {
    slack.channels.splice(0, 1);
    slack.asked.length = 0;
    await ok();
    expect(slack.asked.filter((a) => a.channel === "C0GEN")).toEqual([]);
    expect(await channel("#annonces")).toBeDefined();
    const allowed = /^(auth\.test|conversations\.(list|history|replies|info)|users\.(info|list|conversations)|search\.messages)$/;
    expect(slack.calls.filter((c) => !allowed.test(c))).toEqual([]);
  });

  it("beaucoup de canaux : dix par passage, chacun son tour", async () => {
    for (let i = 0; i < 24; i++) {
      const id = `C1${String(i).padStart(2, "0")}`;
      slack.channels.push({ id, name: `essai-${i}` });
      slack.history[id] = [{ ts: ago(100 + i), user: "U0MAX", text: `Message ${i}` }];
    }
    const seen = new Set<string>();
    for (let pass = 0; pass < 3; pass++) {
      slack.asked.length = 0;
      await ok();
      const read = new Set(slack.asked.filter((a) => a.method === "conversations.info").map((a) => a.channel!));
      expect(read.size).toBeLessThanOrEqual(10);
      read.forEach((c) => seen.add(c));
    }
    expect(seen.size).toBe(25);
  });
});
