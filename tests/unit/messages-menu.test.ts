import { describe, expect, it } from "vitest";
import {
  conversations,
  initialFilter,
  inView,
  navCounts,
  matches,
  restoredFilter,
  toggled,
  type Conversation,
} from "@/domains/messages/inbox";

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
  it("en sourdine : seulement dans sa vue, dans aucune autre ni aucun compteur", () => {
    const muted = { ...base, muted: true, unread: 2 };
    expect(inView(muted, { view: "tous" })).toBe(false);
    expect(inView(muted, { view: "non-lus" })).toBe(false);
    expect(inView(muted, { view: "a-repondre" })).toBe(false);
    expect(inView(muted, { view: "sourdine" })).toBe(true);
    expect(inView(base, { view: "sourdine" })).toBe(false);
    // Archivée ET en sourdine : elle reste dans les archives.
    expect(inView({ ...muted, archived: true }, { view: "archivees" })).toBe(true);
    expect(inView({ ...muted, archived: true }, { view: "sourdine" })).toBe(false);
    const counts = navCounts([muted, { ...base, key: "thread/autre", unread: 1 }]);
    expect(counts.views.tous).toBe(1);
    expect(counts.views.sourdine).toBe(1);
    expect(counts.platforms[base.channel as keyof typeof counts.platforms]).toBe(1);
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

describe("filtres à plusieurs valeurs (16B)", () => {
  const rows: Conversation[] = [
    { ...base, key: "w", channel: "WhatsApp", contextId: "tigerstorm" },
    { ...base, key: "s", channel: "Slack", contextId: "pret", otherProjects: ["tigerstorm"], categories: ["sport", "famille"] },
    { ...base, key: "m", channel: "Messenger", contextId: "tigerstorm" },
    { ...base, key: "i", channel: "WhatsApp" },
  ];
  const keys = (filter: Parameters<typeof conversations>[1]) =>
    conversations(rows, filter)
      .map((r) => r.key)
      .sort();
  it("les valeurs d'une famille s'ajoutent, les familles se combinent, une conversation sort une fois", () => {
    expect(keys({ ...initialFilter, channels: ["WhatsApp", "Slack"] })).toEqual(["i", "s", "w"]);
    expect(keys({ ...initialFilter, channels: ["WhatsApp", "Slack"], projects: ["tigerstorm"] })).toEqual(["s", "w"]);
    expect(keys({ ...initialFilter, projects: ["pret", "tigerstorm"], categories: ["sport", "famille"] })).toEqual(["s"]);
    expect(matches(rows[3]!, initialFilter)).toBe(true);
  });
  it("cocher puis décocher rend le filtre d'avant", () => {
    const on = toggled(toggled(initialFilter, "channels", "Slack"), "channels", "WhatsApp");
    expect(on.channels).toEqual(["Slack", "WhatsApp"]);
    expect(toggled(toggled(on, "channels", "Slack"), "channels", "WhatsApp")).toEqual(initialFilter);
  });
  it("un choix gardé ne ramène que des valeurs encore proposées, et jamais un texte", () => {
    const offered = { channels: ["WhatsApp"], kinds: ["dm"], projects: [], categories: [], persons: [], accounts: [] };
    const saved = { channels: ["Slack", "WhatsApp"], projects: ["disparu"], kinds: "dm", task: "linked", term: "secret" };
    expect(restoredFilter(saved, offered)).toEqual({ ...initialFilter, channels: ["WhatsApp"], task: "linked" });
    for (const broken of [null, 3, "x", { task: "autre" }]) expect(restoredFilter(broken, offered)).toEqual(initialFilter);
  });
});
