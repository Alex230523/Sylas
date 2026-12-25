import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { runConnectorSync } from "@/connectors/runner";
import { slackConnector } from "@/connectors/slack";
import { connectSlack, SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { getConnector } from "@/connectors/store";
import { countSlackWaiting, listSlackWaiting } from "@/domains/mail/slack";
import { slackAlertAllowed } from "@/domains/messages/alerts";
import { fromSlack, fromThread, inView } from "@/domains/messages/inbox";
import { buildRecap } from "@/domains/messages/recap";
import { mergeWaiting, slackThreadLinks } from "@/domains/messages/slack-threads";
import { listThreads, setThreadExcluded, setThreadPrivate, subThread, threadEntries } from "@/domains/messages/threads";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createLogger } from "@/lib/logger";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_SLACK_TOKEN, FakeSlack } from "../support/fake-slack";

/** Étape 16A (Communication V7, MSG5 et MSG7), contre une fausse API Slack : une ligne par conversation, fils de réponses. */
let db: TestDatabase;
let slack: FakeSlack;
const keys = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const act = (name: Parameters<typeof runAction>[2], input: unknown) =>
  runAction(db.pool, { kind: "owner" }, name, input as never, {}, { keyring: () => keys });
const sync = async () =>
  expect(
    await runConnectorSync(db.pool, keys, (await getConnector(db.pool, SLACK_CONNECTOR_ID))!, slackConnector(), logger, "manual"),
  ).toMatchObject({ status: "ok" });
const thread = async (title: string) =>
  (await listThreads(db.pool, keys, { source: "slack", includeExcluded: true })).threads.find((t) => t.title === title)!;
const rows = async () =>
  mergeWaiting(await listSlackWaiting(db.pool), (await listThreads(db.pool, keys, { source: "slack" })).threads.map(fromThread), fromSlack);
const calls = (method: string) => slack.calls.filter((c) => c === method).length;

beforeAll(async () => {
  db = await createTestDatabase("slack_conversations");
  slack = await new FakeSlack().start();
  const root = slack.history.D0MAX!.find((m) => m.text === "Voici le devis")!;
  root.files = [{ name: "devis-fictif.pdf", mimetype: "application/pdf", size: 1200 }];
  slack.replyInThread("D0MAX", root.ts, "U0MAX", "Version corrigée", 3000);
  slack.replyInThread("D0MAX", root.ts, "U0ALEX", "Bien reçu", 2900);
  await connectSlack(db.pool, keys, { token: FAKE_SLACK_TOKEN }, "owner", {}, { apiUrl: slack.url });
  await sync();
});
afterAll(async () => {
  await slack?.stop();
  await db?.drop();
});

describe("Une ligne par conversation", () => {
  it("l'échange en attente rejoint sa conversation ; une mention de canal garde sa ligne", async () => {
    const list = await rows();
    expect(list.map((r) => [r.sender, r.kind, Boolean(r.waiting), Boolean(r.threadId)]).sort()).toEqual([
      ["Léa Témoin", "dm", true, true],
      ["Léa Témoin", "mention", false, false],
      ["Max Essai", "dm", false, true],
      ["Slackbot", "dm", false, true],
    ]);
    const answer = list.filter((r) => inView(r, { view: "a-repondre" })).map((r) => r.kind);
    expect(answer.sort()).toEqual(["dm", "mention"]);
    // Ce qui précède la dernière réponse d'Alex est lu ; Max n'a rien en attente.
    expect((await thread("Léa Témoin")).unread).toBe(2);
    expect((await thread("Max Essai")).unread).toBe(0);
  });

  it("dans le résumé, un message privé n'a qu'une carte", async () => {
    const recap = await buildRecap(db.pool, keys, { period: "24h", slack: await listSlackWaiting(db.pool) });
    const lea = recap.cards.filter((c) => c.title === "Léa Témoin");
    expect(lea.map((c) => [c.kind, c.mention, c.answered]).sort()).toEqual([
      ["slack", true, false],
      ["thread", false, false],
    ]);
  });

  it("contact, projet et échéance choisis d'un côté valent de l'autre", async () => {
    const waiting = async () => (await listSlackWaiting(db.pool)).find((w) => w.id === "dm:D0LEA")!;
    const base = { personId: null, showIdentity: false };
    await act("slack.waiting.links", {
      ...base,
      id: "dm:D0LEA",
      contextId: "tigerstorm",
      due: "2027-01-15",
      revision: (await waiting()).revision,
    });
    const t = await thread("Léa Témoin");
    expect([t.contextId, t.due]).toEqual(["tigerstorm", "2027-01-15"]);
    await act("slack.waiting.links", { ...base, id: `thread:${t.id}`, contextId: "pret", due: null, revision: t.revision });
    expect(await waiting()).toMatchObject({ contextId: "pret", due: null });
    await sync();
    expect(await thread("Léa Témoin")).toMatchObject({ contextId: "pret", due: null });
  });

  it("le lien ouvre la conversation dans Slack", async () => {
    const t = await thread("Léa Témoin");
    expect((await slackThreadLinks(db.pool, keys, "https://espace-essai.slack.example.test/", [t.id])).get(t.id)).toBe(
      "https://espace-essai.slack.example.test/archives/D0LEA",
    );
  });

  it("privée : extrait masqué et aucune alerte ; exclue : elle n'attend plus rien ici", async () => {
    const { id } = await thread("Léa Témoin");
    await setThreadPrivate(db.pool, { id, value: true }, "owner");
    expect((await listSlackWaiting(db.pool)).find((w) => w.id === "dm:D0LEA")!.excerpt).toBe("Conversation privée");
    expect(await slackAlertAllowed(db.pool, ["dm:D0LEA"])).toBe(false);
    await setThreadPrivate(db.pool, { id, value: false }, "owner");
    expect(await slackAlertAllowed(db.pool, ["dm:D0LEA"])).toBe(true);
    const before = await countSlackWaiting(db.pool);
    await setThreadExcluded(db.pool, { id, value: true }, "owner");
    expect((await listSlackWaiting(db.pool)).map((w) => w.kind)).toEqual(["mention"]);
    expect(await countSlackWaiting(db.pool)).toBe(before - 1);
    await setThreadExcluded(db.pool, { id, value: false }, "owner");
  });

  it("répondue dans Slack, la conversation reste, lue et sans attente", async () => {
    slack.replyFromSlack("D0LEA", "Oui, j'y serai");
    await sync();
    const row = (await rows()).find((r) => r.sender === "Léa Témoin" && r.threadId)!;
    expect(row).toMatchObject({ unread: 0, lastFromMe: true });
    expect(row.waiting).toBeUndefined();
    expect(row.sourceId).toBe(`thread:${row.threadId}`);
  });
});

describe("Fils de réponses (MSG7)", () => {
  it("le message d'origine compte ses réponses ; le fil s'ouvre depuis l'origine ou une réponse", async () => {
    const { id } = await thread("Max Essai");
    const { entries } = await threadEntries(db.pool, keys, id);
    const root = entries.find((e) => e.text === "Voici le devis")!;
    expect([root.replies, root.media.map((m) => m.name)]).toEqual([2, ["devis-fictif.pdf"]]);
    const reply = entries.find((e) => e.text === "Bien reçu")!;
    expect(reply.quoted).toMatchObject({ id: root.id, excerpt: "Voici le devis" });
    for (const from of [root, reply]) {
      const view = await subThread(db.pool, keys, id, from.id);
      expect([view.root?.text, view.replies.map((r) => r.text), view.partial]).toEqual([
        "Voici le devis",
        ["Version corrigée", "Bien reçu"],
        false,
      ]);
    }
    await expect(subThread(db.pool, keys, (await thread("Léa Témoin")).id, root.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("ne relit un fil que s'il a une réponse nouvelle, et la compte non lue", async () => {
    const before = calls("conversations.replies");
    // Une mention de canal en relit un à chaque passage ; celui de Max est à jour.
    await sync();
    expect(calls("conversations.replies")).toBe(before + 1);
    const root = slack.history.D0MAX!.find((m) => m.text === "Voici le devis")!;
    slack.replyInThread("D0MAX", root.ts, "U0MAX", "Une dernière chose");
    await sync();
    expect(calls("conversations.replies")).toBe(before + 3);
    const t = await thread("Max Essai");
    expect(t.unread).toBe(1);
    expect((await threadEntries(db.pool, keys, t.id)).entries.filter((e) => e.text === "Version corrigée")).toHaveLength(1);
    expect(slack.calls.filter((c) => /^(chat|reactions|files|conversations\.(mark|join|open))/.test(c))).toEqual([]);
  });
});
