import { describe, expect, it } from "vitest";
import { generateKey, keyedDigest, keyedDigests, parseKeyring } from "@/lib/crypto/field-encryption";
import { entrySortKey, relayBatchInput, type ThreadSummary } from "@/domains/messages/threads";
import { fromThread } from "@/domains/messages/inbox";
import { slackText } from "@/domains/messages/slack";

describe("Conversations durables : parties pures", () => {
  it("ordonne selon la clé native, chiffres complétés ; à défaut l'heure puis l'identifiant", () => {
    const keys = ["9", "10", "100"].map((sortKey) => entrySortKey({ sortKey, timestamp: "2026-01-01T00:00:00Z", id: "x" }));
    expect([...keys].sort()).toEqual(keys);
    const slack = ["1700000000.000200", "1700000000.0003", "1700000001.000001"].map((sortKey) =>
      entrySortKey({ sortKey, timestamp: "2026-01-01T00:00:00Z", id: "x" }),
    );
    expect([...slack].sort()).toEqual(slack);
    const a = entrySortKey({ timestamp: "2026-01-01T00:00:00Z", id: "a" });
    const b = entrySortKey({ timestamp: "2026-01-01T00:00:00Z", id: "b" });
    expect(a < b).toBe(true);
  });

  it("empreinte à clé : stable, propre à son contexte, retrouvée après une rotation de clé", () => {
    const old = parseKeyring(`ancienne:${generateKey()}`);
    const rotated = parseKeyring(`nouvelle:${generateKey()},ancienne:${generateKey()}`);
    const value = "!conversation-fictive:example.test";
    expect(keyedDigest(old, value, "un")).toBe(keyedDigest(old, value, "un"));
    expect(keyedDigest(old, value, "un")).not.toBe(keyedDigest(old, value, "deux"));
    expect(keyedDigest(old, value, "un")).toMatch(/^ancienne\.[0-9a-f]{64}$/);
    expect(keyedDigest(old, value, "un")).not.toContain("fictive");
    const both = parseKeyring(`nouvelle:${generateKey()},ancienne:${[...old.keys.values()][0]!.toString("base64")}`);
    expect(keyedDigests(both, value, "un")).toContain(keyedDigest(old, value, "un"));
    expect(keyedDigests(rotated, value, "un")).toHaveLength(2);
  });

  it("contrat 2 : refuse un texte au-delà de la limite et un champ inconnu", () => {
    const base = { version: 2, platform: "WhatsApp", account: "a", chats: [], items: [] };
    expect(relayBatchInput.safeParse(base).success).toBe(true);
    expect(relayBatchInput.safeParse({ ...base, extra: 1 }).success).toBe(false);
    const item = { chat: "c", id: "1", outgoing: false, timestamp: "2026-01-01T00:00:00Z", text: "x".repeat(64_001) };
    expect(relayBatchInput.safeParse({ ...base, items: [item] }).success).toBe(false);
    expect(relayBatchInput.safeParse({ ...base, items: [{ ...item, text: "x" }] }).success).toBe(true);
  });

  it("une ligne de liste par fil : « Vous » pour Alex, le prénom dans un groupe, rien en mode privé", () => {
    const thread: ThreadSummary = {
      id: "00000000-0000-4000-8000-000000000001",
      platform: "WhatsApp",
      source: "beeper",
      kind: "group",
      title: "Groupe fictif",
      excluded: false,
      privateMode: false,
      personId: null,
      contextId: null,
      due: null,
      revision: 0,
      lastMessageAt: new Date("2026-01-01T10:00:00Z"),
      last: { direction: "in", author: "Lou Fictif", text: "Rendez-vous à 11 h", media: 0 },
      entries: 6,
      historyComplete: false,
      oldestSeenAt: null,
      readSortKey: null,
      unread: 2,
      favorite: false,
      pinned: false,
      archived: false,
      muted: false,
      translate: false,
      handled: false,
      categories: [],
      otherProjects: [],
      accountId: "compte",
    };
    expect(fromThread(thread)).toMatchObject({
      kind: "group",
      excerpt: "Lou : Rendez-vous à 11 h",
      messages: 6,
      sourceId: `thread:${thread.id}`,
    });
    expect(fromThread({ ...thread, last: { ...thread.last!, direction: "out" } }).excerpt).toBe("Vous : Rendez-vous à 11 h");
    const hidden = fromThread({ ...thread, privateMode: true });
    expect(hidden.excerpt).toBe("Conversation privée");
    expect(JSON.stringify(hidden)).not.toContain("Rendez-vous");
  });

  it("texte Slack complet : liens et mentions lisibles, retours à la ligne gardés, rien de coupé", () => {
    const long = "a".repeat(500);
    expect(slackText(`<@U1|lou> voir <https://example.test|le lien>\n${long}`)).toBe(`@lou voir le lien (https://example.test)\n${long}`);
  });
});
