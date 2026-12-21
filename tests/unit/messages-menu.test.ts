import { describe, expect, it } from "vitest";
import { conversations, initialFilter, inView, type Conversation } from "@/domains/messages/inbox";

/** Communication V7, étape 05C (MSG5) : les vues du menu de Messages et l'ordre de la liste. */
const base: Conversation = {
  key: "thread/a",
  sourceId: "thread:a",
  channel: "WhatsApp",
  kind: "dm",
  sender: "Lou Fictive",
  place: "Beeper",
  excerpt: "Rendez-vous à 11 h",
  messages: 3,
  received: 1000,
  link: "https://web.whatsapp.com/",
  taskId: null,
  personId: null,
  contextId: null,
  due: null,
  showIdentity: false,
  revision: 0,
  threadId: "a",
  unread: 0,
  lastFromMe: false,
};

describe("inView", () => {
  it("« À répondre » : le dernier message n'est pas d'Alex ; Slack attend toujours une réponse", () => {
    expect(inView(base, { view: "a-repondre" })).toBe(true);
    expect(inView({ ...base, lastFromMe: true }, { view: "a-repondre" })).toBe(false);
    expect(inView({ ...base, threadId: undefined, channel: "Slack" }, { view: "a-repondre" })).toBe(true);
  });
  it("Sans classement : ni projet ni catégorie", () => {
    expect(inView(base, { view: "sans-classement" })).toBe(true);
    expect(inView({ ...base, categories: ["famille"] }, { view: "sans-classement" })).toBe(false);
    expect(inView({ ...base, contextId: "tigerstorm" }, { view: "sans-classement" })).toBe(false);
  });
});

describe("conversations", () => {
  it("les épinglées passent en tête, puis les plus récentes ; la recherche voit les catégories", () => {
    const rows = [
      { ...base, key: "thread/a", received: 3000 },
      { ...base, key: "thread/b", received: 1000, pinned: true },
      { ...base, key: "thread/c", received: 2000, categories: ["sport"] },
    ];
    expect(conversations(rows, initialFilter).map((r) => r.key)).toEqual(["thread/b", "thread/a", "thread/c"]);
    expect(conversations(rows, { ...initialFilter, term: "sport" }).map((r) => r.key)).toEqual(["thread/c"]);
  });
});
