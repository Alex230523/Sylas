import { randomBytes } from "node:crypto";
import { describe, it, expect } from "vitest";
import { previewFile } from "@/domains/messages/share-format";
import { shareSchema, shareMessage, listShared } from "@/domains/messages/shared";
import type { Queryable } from "@/lib/db";
describe("Partage Mac", () => {
  it("reconnaît les deux présentations WhatsApp et les lignes de suite", () => {
    const items = previewFile(
      "WhatsApp",
      "[16/12/2024, 09:11:12] Ana: Bonjour\nSuite\n17/12/24, 12:00 - Bob: Salut\n17/12/24, 12:01 - Annonce système",
    );
    expect(items.map((p) => p.text)).toEqual(["Salut", "Bonjour\nSuite"]);
  });
  it("ignore les dates impossibles", () => {
    expect(previewFile("WhatsApp", "31/02/2025, 09:12 - Ana: faux")).toEqual([]);
  });
  it.each(["Messenger", "Instagram"] as const)("lit uniquement les textes de %s", (p) => {
    expect(
      previewFile(
        p,
        JSON.stringify({ messages: [{ sender_name: "Ana", timestamp_ms: 1700000000000, content: "Bonjour" }, { photos: [] }] }),
      ),
    ).toHaveLength(1);
  });
  it("préserve les virgules, guillemets et lignes du CSV", () => {
    expect(previewFile("LinkedIn", 'FROM,DATE,CONTENT\r\nAna,2024-12-01 09:00:00 UTC,"Bonjour, ""Alex""\nsuite"')[0]?.text).toBe(
      'Bonjour, "Alex"\nsuite',
    );
  });
  it("refuse les autres sources et les envois trop longs", () => {
    const input = { sender: "Ana", text: "test", received: "2024-01-01T10:00:00.000Z", platform: "WhatsApp" };
    for (const patch of [
      { platform: "WhatsApp Business" },
      { platform: "Signal" },
      { text: "x".repeat(4001) },
      { url: "http://example.test" },
    ])
      expect(shareSchema.safeParse({ ...input, ...patch }).success).toBe(false);
  });
  it("chiffre nom et extrait, ne les journalise pas et déchiffre à la lecture", async () => {
    const keys = { activeId: "test", keys: new Map([["test", randomBytes(32)]]) };
    const writes: unknown[][] = [];
    const db = {
      query: async (sql: string, params: unknown[]) => {
        if (sql.startsWith("SELECT")) {
          const [id, platform, content_encrypted, received] = writes[0] as string[];
          return { rows: [{ id, platform, content_encrypted, received_at: new Date(received!) }] };
        }
        writes.push(params);
        return { rows: [{ id: "1" }] };
      },
    } as unknown as Queryable;
    const sample = {
      platform: "WhatsApp" as const,
      sender: "Exemple Contact",
      text: "Extrait confidentiel",
      received: "2024-01-01T10:00:00.000Z",
    };
    await shareMessage(db, keys, sample, "owner");
    expect(writes).toHaveLength(2);
    expect(JSON.stringify(writes)).not.toContain(sample.text);
    expect(JSON.stringify(writes)).not.toContain(sample.sender);
    expect((await listShared(db, keys))[0]).toMatchObject({ sender: sample.sender, excerpt: sample.text, channel: "WhatsApp" });
  });
});
