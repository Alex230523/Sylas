import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { receiveThreads } from "@/domains/messages/bridge";
import { groupPortraits } from "@/domains/messages/portraits";
import { listThreads, relayBatchInput } from "@/domains/messages/threads";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 16B : qui compose le portrait d'un groupe. Vraie base, relève fictive. */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const send = (chat: string, type: "single" | "group", senders: (string | null)[]) =>
  receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-portraits",
      chats: [{ id: chat, type, title: chat }],
      items: senders.map((sender, i) => ({
        chat,
        id: `${chat}-${i}`,
        outgoing: sender === null,
        sender: sender ?? "Alex",
        timestamp: new Date(Date.UTC(2026, 0, 2, 9, i)).toISOString(),
        sortKey: String(1000 + i),
        text: "Message fictif",
      })),
    }),
    "owner",
  );
const portraitOf = async (title: string) => {
  const all = (await listThreads(db.pool, keyring, { includeExcluded: true })).threads;
  const id = all.find((t) => t.title === title)!.id;
  return (await groupPortraits(db.pool, keyring, [id])).get(id);
};

beforeAll(async () => {
  db = await createTestDatabase("messages_portraits");
});
afterAll(() => db.drop());

describe("Portrait d'un groupe", () => {
  it("les trois derniers auteurs, sans doublon ni Alex, dans un ordre fixe", async () => {
    await send("Équipe", "group", ["Ancien Fictif", "Zoé Fictive", "Lou Fictive", "Zoé Fictive", null, "Ada Fictive", null]);
    expect(await portraitOf("Équipe")).toEqual(["Ada Fictive", "Lou Fictive", "Zoé Fictive"]);
  });
  it("rien pour une conversation directe, privée ou exclue, ni pour un message supprimé", async () => {
    await send("Ada Fictive", "single", ["Ada Fictive"]);
    expect(await portraitOf("Ada Fictive")).toBeUndefined();
    await db.pool.query("UPDATE message_entries SET deleted_at = now() WHERE sort_key LIKE '%1005'");
    expect(await portraitOf("Équipe")).toEqual(["Ancien Fictif", "Lou Fictive", "Zoé Fictive"]);
    await db.pool.query("UPDATE message_threads SET private_mode = true");
    expect(await portraitOf("Équipe")).toBeUndefined();
    await db.pool.query("UPDATE message_threads SET private_mode = false, excluded_at = now()");
    expect(await portraitOf("Équipe")).toBeUndefined();
    expect((await groupPortraits(db.pool, keyring, [])).size).toBe(0);
  });
});
