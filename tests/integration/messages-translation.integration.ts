import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { fromThread } from "@/domains/messages/inbox";
import { receiveThreads } from "@/domains/messages/bridge";
import { getThread, relayBatchInput, threadEntries } from "@/domains/messages/threads";
import { translateEntries, translateReply, TranslatorError, type Translator } from "@/domains/messages/translations";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Traduction des messages (V7 MSG9, étape 17D) contre une vraie base et un traducteur inventé : ce qui part au moteur, ce
 * qui n'y part jamais, la langue proposée pour répondre, et le choix « Traduire ce fil ». Aucune traduction n'est gardée.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
let threadId = "";
let otherId = "";
const ids = new Map<string, string>();
const asked: { from: string; to: string; texts: string[] }[] = [];
const translator: Translator = {
  async translate(input) {
    asked.push(input);
    return input.texts.map((t) => `<${input.to}> ${t}`);
  },
};
const NL = "Hoi, we vertrekken om 8u15 met Thomas.";
const LONG = "Dit is een heel lang bericht van de club. ".repeat(250);

beforeAll(async () => {
  db = await createTestDatabase("messages_traduction");
  const items: [string, string, string, boolean?][] = [
    ["fil-t", "nl", NL],
    ["fil-t", "fr", "On se voit demain ?"],
    ["fil-t", "court", "Ok top"],
    ["fil-t", "en", "Are you there?"],
    ["fil-t", "nl2", "Dat is goed, tot morgen!"],
    ["fil-t", "moi", "Ja, ik ben er ook.", true],
    ["fil-t", "long", LONG],
    ["fil-autre", "a1", "Ik kom niet."],
  ];
  await receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-traduction",
      chats: ["fil-t", "fil-autre"].map((id) => ({ id, title: `Fictif ${id}`, type: "single" })),
      items: items.map(([chat, id, text, outgoing], i) => ({
        chat,
        id,
        text,
        outgoing: outgoing ?? false,
        sender: outgoing ? "Alex" : "Lou Fictive",
        timestamp: new Date(Date.UTC(2026, 0, 3, 9, i)).toISOString(),
        sortKey: String(1000 + i),
      })),
    }),
    "owner",
  );
  const { rows } = await db.pool.query<{ id: string; thread_id: string; sort_key: string }>(
    "SELECT id, thread_id, sort_key FROM message_entries ORDER BY sort_key",
  );
  rows.forEach((r, i) => ids.set(items[i]![1], r.id));
  threadId = rows[0]!.thread_id;
  otherId = rows.at(-1)!.thread_id;
});
afterAll(() => db?.drop());

const translate = (names: string[], from?: "nl" | "en" | "de") =>
  translateEntries(db.pool, keyring, translator, { threadId, entryIds: names.map((n) => ids.get(n)!), from });

describe("traduire des messages", () => {
  it("groupe par langue ; laisse le français, l'inconnu et le trop long ; ne prend rien dans un autre fil", async () => {
    asked.length = 0;
    const done = new Map((await translate(["nl", "fr", "court", "en", "nl2", "moi", "long", "a1"])).map((m) => [m.id, m]));
    expect(done.get(ids.get("nl")!)).toEqual({ id: ids.get("nl"), status: "traduit", from: "nl", text: `<fr> ${NL}`, missing: [] });
    expect(done.get(ids.get("moi")!)).toMatchObject({ status: "traduit", from: "nl" });
    expect(done.get(ids.get("en")!)).toMatchObject({ status: "traduit", from: "en" });
    expect(done.get(ids.get("fr")!)?.status).toBe("francais");
    expect(done.get(ids.get("court")!)?.status).toBe("inconnue");
    expect(done.get(ids.get("long")!)?.status).toBe("trop-long");
    expect(done.has(ids.get("a1")!)).toBe(false);
    expect(asked).toHaveLength(2);
    expect(asked.flatMap((a) => a.texts).join()).not.toContain("demain");
  });
  it("suit la langue choisie par Alex quand elle n'est pas reconnue", async () => {
    expect((await translate(["court"], "nl"))[0]).toMatchObject({ status: "traduit", from: "nl", text: "<fr> Ok top" });
  });
  it("n'enregistre rien : ni table, ni événement, ni journal", async () => {
    const count = async () =>
      (await db.pool.query(`SELECT (SELECT count(*) FROM events)::int AS e, (SELECT count(*) FROM audit_log)::int AS a`)).rows[0];
    const before = await count();
    const entries = JSON.stringify((await threadEntries(db.pool, keyring, threadId, { limit: 40 })).entries);
    await translate(["nl"]);
    await translateReply(db.pool, keyring, translator, { conversationKey: `thread/${threadId}`, text: "Oui." });
    expect(await count()).toEqual(before);
    expect(JSON.stringify((await threadEntries(db.pool, keyring, threadId, { limit: 40 })).entries)).toBe(entries);
  });
  it("dit ce qui manque et explique une panne sans parler technique", async () => {
    const lossy: Translator = { translate: async ({ texts }) => texts.map(() => "On part à 8 h.") };
    const [m] = await translateEntries(db.pool, keyring, lossy, { threadId, entryIds: [ids.get("nl")!] });
    expect(m).toMatchObject({
      missing: [
        { kind: "nombre", value: "15" },
        { kind: "nom", value: "Thomas" },
      ],
    });
    const down: Translator = { translate: () => Promise.reject(new TranslatorError("injoignable")) };
    await expect(translateEntries(db.pool, keyring, down, { threadId, entryIds: [ids.get("nl")!] })).rejects.toMatchObject({
      code: "UNAVAILABLE",
      message: expect.stringContaining("ne répond pas"),
    });
  });
});

describe("traduire une réponse", () => {
  it("propose la langue des autres, montre le retour en français, et accepte une autre langue", async () => {
    const conversationKey = `thread/${threadId}`;
    expect(await translateReply(db.pool, keyring, translator, { conversationKey, text: "Oui." })).toEqual({
      to: "nl",
      text: "<nl> Oui.",
      back: "<fr> <nl> Oui.",
      missing: [],
    });
    expect((await translateReply(db.pool, keyring, translator, { conversationKey, text: "Oui.", to: "de" })).to).toBe("de");
    expect((await translateReply(db.pool, keyring, translator, { conversationKey: "slack/C1", text: "Oui." })).to).toBe("nl");
    await expect(translateReply(db.pool, keyring, translator, { conversationKey, text: "  " })).rejects.toThrow();
  });
});

describe("« Traduire ce fil »", () => {
  const set = (value: boolean) => runAction(db.pool, { kind: "owner" }, "messages.thread.flag", { threadId, flag: "translate", value }, {});
  it("se garde par conversation, avec un événement sans contenu", async () => {
    await set(true);
    const thread = (await getThread(db.pool, keyring, threadId))!;
    expect(fromThread(thread).translate).toBe(true);
    expect((await getThread(db.pool, keyring, otherId))!.translate).toBe(false);
    const { rows } = await db.pool.query(
      "SELECT payload FROM events WHERE type = 'messages.thread_settings_changed' ORDER BY id DESC LIMIT 1",
    );
    expect(rows[0].payload).toEqual({ setting: "translate", value: true });
    await set(false);
    expect((await getThread(db.pool, keyring, threadId))!.translate).toBe(false);
  });
  it("ne traduit plus rien d'une conversation exclue", async () => {
    await db.pool.query("UPDATE message_threads SET excluded_at = now() WHERE id = $1", [threadId]);
    await expect(translate(["nl"])).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
