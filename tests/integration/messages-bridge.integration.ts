import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { setModuleEnabled } from "@/lib/modules/settings";
import { bridgeInput, receiveMessages } from "@/domains/messages/bridge";
import { countMessagesToHandle } from "@/domains/messages/counts";
import { listShared } from "@/domains/messages/shared";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La relève du Mac contre une vraie base : un message n'entre qu'une fois, une
 * relève toutes les deux minutes n'empile pas les alertes, le compteur du menu
 * ne compte que ce qui attend une réponse, et un module coupé refuse la relève.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const item = (n: number) => ({
  platform: "Messenger" as const,
  sender: "Personne fictive",
  text: `Contenu fictif ${n}`,
  received: new Date(Date.UTC(2026, 0, 1, 12, n)).toISOString(),
  digest: String(n).padStart(64, "0"),
});

beforeAll(async () => {
  db = await createTestDatabase("messages_bridge");
});
afterAll(async () => {
  await db?.drop();
});

describe("Relève des messages", () => {
  it("garde chaque message une fois, chiffré, et une seule alerte non lue", async () => {
    expect(await receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(1), item(2)] }), "owner")).toEqual({ added: 2 });
    expect(await receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(2), item(3)] }), "owner")).toEqual({ added: 1 });
    const raw = await db.pool.query<{ content_encrypted: string }>("SELECT content_encrypted FROM shared_messages");
    expect(raw.rows).toHaveLength(3);
    expect(raw.rows.every((r) => !r.content_encrypted.includes("Contenu fictif"))).toBe(true);
    expect((await listShared(db.pool, keyring)).map((m) => m.excerpt).sort()).toEqual([
      "Contenu fictif 1",
      "Contenu fictif 2",
      "Contenu fictif 3",
    ]);
    const alerts = await db.pool.query("SELECT 1 FROM notifications WHERE source='messages' AND read_at IS NULL");
    expect(alerts.rows).toHaveLength(1);
  });

  it("ne compte au menu que les messages qui attendent une réponse", async () => {
    expect(await countMessagesToHandle(db.pool)).toBe(0);
    await db.pool.query(
      "UPDATE shared_messages SET reply_due=CURRENT_DATE WHERE id=(SELECT id FROM shared_messages ORDER BY received_at LIMIT 1)",
    );
    expect(await countMessagesToHandle(db.pool)).toBe(1);
  });

  it("refuse la relève quand le module est coupé, sans rien écrire", async () => {
    await setModuleEnabled(db.pool, "messages", false, "owner");
    await expect(receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(4)] }), "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const receipts = await db.pool.query("SELECT 1 FROM message_receipts");
    expect(receipts.rows).toHaveLength(3);
    await setModuleEnabled(db.pool, "messages", true, "owner");
    expect(await receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(4)] }), "owner")).toEqual({ added: 1 });
  });
});
