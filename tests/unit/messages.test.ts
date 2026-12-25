import { describe, it, expect } from "vitest";
import { conversations, initialFilter, fromSlack } from "@/domains/messages/inbox";
import { slackDigest } from "@/domains/messages/digest";
const a = fromSlack({
  kind: "dm",
  id: "a",
  place: "privé",
  author: "Léa",
  excerpt: "Réunion",
  receivedAt: new Date(1000),
  messages: 2,
  taskId: null,
  permalink: "https://example.test",
});
const b = { ...a, key: "slack/b", kind: "mention" as const, place: "#club", received: 2000, taskId: "t" };
describe("Messages", () => {
  it("trie sans modifier les sources", () => {
    const items = [a, b];
    expect(conversations(items, initialFilter)).toEqual([b, a]);
    expect(items[0]).toBe(a);
  });
  it("combine accents, type, suivi et plateforme", () => {
    expect(
      conversations([a, b], { ...initialFilter, term: "LEA reunion", kinds: ["mention"], channels: ["Slack"], task: "linked" }),
    ).toEqual([b]);
    expect(conversations([a, b], { ...initialFilter, channels: ["WhatsApp"] })).toEqual([]);
  });
  it("isole les extraits des données de connexion", () => {
    expect(a.key).toBe("slack/a");
    expect(a.received).toBe(1000);
    expect(a).not.toHaveProperty("token");
  });
  it("n’annonce pas les archives ni les répétitions", () => {
    const date = new Date(5000);
    const init = slackDigest(null, ["4"], date);
    expect(init.notification).toBeNull();
    const result = slackDigest(init.cursor, ["4", "6.12", "6.13"], date);
    expect(result.notification).toMatchObject({ body: "2 nouveaux échanges à consulter.", push: true, href: "/messages" });
    expect(slackDigest(result.cursor, ["6.13"], date).notification).toBeNull();
    expect(slackDigest(result.cursor, [], date).cursor).toBe(result.cursor);
  });
});

describe("Liens des échanges", () => {
  it("recherche le nom du carnet et le contexte, même sans accent", () => {
    const linked = { ...a, person: "Chloé", context: "Prêt", personId: "fiche", contextId: "pret" };
    expect(conversations([a, linked], { ...initialFilter, term: "chloe pret", projects: ["pret"], persons: ["fiche"] })).toEqual([linked]);
    expect(conversations([linked], { ...initialFilter, persons: ["autre"] })).toEqual([]);
  });
  it("classe par échéance, puis par récence, sans date en dernier", () => {
    const older = { ...a, due: "2027-01-01" };
    const next = { ...b, due: "2027-01-02" };
    const same = { ...b, due: "2027-01-01" };
    expect(conversations([a, next, older, same], { ...initialFilter, deadline: true })).toEqual([same, older, next, a]);
  });
  it("masque les noms au départ", () => {
    expect(a.showIdentity).toBe(false);
  });
});
