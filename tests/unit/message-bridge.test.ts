import { randomBytes, randomUUID } from "node:crypto";
import { describe, it, expect } from "vitest";
import { bridgeInput, receiveMessages } from "@/domains/messages/bridge";
import { authorize } from "@/actions/action";
import type { Queryable } from "@/lib/db";
const item = {
  platform: "Messenger",
  sender: "Fictif",
  text: "Contenu fictif",
  received: "2025-12-31T12:30:45.123Z",
  digest: "a".repeat(64),
};
describe("Passerelle Messages", () => {
  it("refuse un réseau inconnu, une empreinte invalide ou un lot excessif", () => {
    for (const items of [[{ ...item, platform: "Signal" }], [{ ...item, digest: "x" }], Array(21).fill(item)])
      expect(bridgeInput.safeParse({ items }).success).toBe(false);
  });
  it("refuse le jeton de capture de tâches", () => {
    const action = { name: "messages.receive", module: "mails", agents: "forbidden", tokenScopes: ["messages"] } as const;
    expect(authorize({ kind: "token", scope: "capture", tokenId: randomUUID() }, action).allowed).toBe(false);
    expect(authorize({ kind: "token", scope: "messages", tokenId: randomUUID() }, action).allowed).toBe(true);
  });
  it("enregistre une seule fois après reprise et regroupe le push", async () => {
    const receipts = new Set<string>();
    const writes: string[] = [];
    const db = {
      query: async (sql: string, params: string[]) => {
        if (sql.includes("message_receipts")) {
          if (receipts.has(params[0]!)) return { rows: [] };
          receipts.add(params[0]!);
        }
        writes.push(sql);
        return { rows: [{ id: randomUUID(), level: "info" }] };
      },
    } as unknown as Queryable;
    const key = { activeId: "k", keys: new Map([["k", randomBytes(32)]]) };
    const batch = bridgeInput.parse({ items: [item, { ...item, digest: "b".repeat(64) }] });
    expect(await receiveMessages(db, key, batch, "owner")).toEqual({ added: 2 });
    expect(await receiveMessages(db, key, batch, "owner")).toEqual({ added: 0 });
    expect(writes.filter((sql) => sql.includes("INSERT INTO notifications"))).toHaveLength(1);
  });
});
