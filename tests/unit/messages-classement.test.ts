import { describe, expect, it } from "vitest";
import { groupConversations, sortConversations } from "@/domains/messages/arrange";
import type { Conversation } from "@/domains/messages/inbox";
import { mentionsProject, proposeProjects, titleNames, type ProjectFacts } from "@/domains/messages/project-rules";

/** Étape 15B : tri, regroupement et propositions de projet. Noms fictifs, sauf les pièges de mots courants. */
const row = (key: string, received: number, more: Partial<Conversation> = {}) =>
  ({ key, received, sender: key, channel: "WhatsApp", categories: [], due: null, ...more }) as Conversation;
const labels = new Map([
  ["sport", "Sport"],
  ["amis", "Amis"],
]);

describe("liste des conversations", () => {
  const rows = [
    row("Zoé", 1, { context: "Projet A", categories: ["sport", "amis"] }),
    row("ada", 3, { categories: ["sport"], channel: "Messenger" }),
    row("Éric", 2, { context: "Projet A", due: "2027-01-01" }),
    row("Épinglé", 0, { pinned: true }),
  ];
  const keys = (list: Conversation[]) => list.map((r) => r.key);
  it("trie, épinglées en tête, sans étiquette en dernier, la plus récente à égalité", () => {
    expect(keys(sortConversations(rows, "recent", labels))).toEqual(["Épinglé", "ada", "Éric", "Zoé"]);
    expect(keys(sortConversations(rows, "ancien", labels))).toEqual(["Épinglé", "Zoé", "Éric", "ada"]);
    expect(keys(sortConversations(rows, "nom", labels))).toEqual(["Épinglé", "ada", "Éric", "Zoé"]);
    expect(keys(sortConversations(rows, "projet", labels))).toEqual(["Épinglé", "Éric", "Zoé", "ada"]);
    expect(keys(sortConversations(rows, "categorie", labels))).toEqual(["Épinglé", "Zoé", "ada", "Éric"]);
    expect(keys(sortConversations(rows, "echeance", labels))).toEqual(["Épinglé", "Éric", "ada", "Zoé"]);
  });
  it("regroupe sans jamais compter une conversation deux fois", () => {
    const sections = groupConversations(rows, "categorie", labels);
    expect(sections.map((s) => [s.label, keys(s.rows)])).toEqual([
      ["Amis", ["Zoé"]],
      ["Sport", ["ada"]],
      ["Sans catégorie", ["Éric", "Épinglé"]],
    ]);
    expect(groupConversations(rows, "canal", labels).map((s) => s.label)).toEqual(["Messenger", "WhatsApp"]);
    expect(groupConversations(rows, "aucun", labels)).toHaveLength(1);
  });
});

describe("projet nommé dans un texte", () => {
  it("un nom d'un mot : avec sa majuscule, hors début de phrase", () => {
    expect(mentionsProject("La réunion Prêt est à 10 h", "Prêt")).toBe(true);
    for (const text of ["Je suis prêt", "Prêt pour demain ?", "Oui. Prêt !", "On y va\nPrêt ?", "- Prêt", "Les Prêts"])
      expect(mentionsProject(text, "Prêt"), text).toBe(false);
  });
  it("un nom de plusieurs mots : entier, sans accents ni majuscules", () => {
    expect(mentionsProject("le dossier parasport manager avance", "Parasport Manager")).toBe(true);
    expect(mentionsProject("le parasport avance", "Parasport Manager")).toBe(false);
  });
  it("dans un titre, le nom exact suffit", () => {
    expect(titleNames("Prêt — équipe", "Prêt")).toBe(true);
    expect(titleNames("Toujours prêt", "Prêt")).toBe(false);
  });
});

describe("proposition", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n));
  const facts = (more: Partial<ProjectFacts>): ProjectFacts => ({
    id: "a",
    label: "Projet A",
    roles: [],
    filed: false,
    titled: false,
    mentions: [],
    refusedAt: null,
    ...more,
  });
  const days = (from: number, count: number) => Array.from({ length: count }, (_, i) => day(from + i));
  it("rien sous trois messages ; motif dit au-delà ; le plus fondé d'abord", () => {
    expect(proposeProjects([facts({ mentions: days(1, 2) })], null)).toEqual([]);
    const list = proposeProjects(
      [facts({ mentions: days(1, 3) }), facts({ id: "b", label: "Projet B", roles: [{ label: "Coach", since: day(1) }] })],
      "Lou",
    );
    expect(list.map((p) => [p.id, p.reasons])).toEqual([
      ["b", ["Lou : Coach"]],
      ["a", ["cité dans 3 messages récents"]],
    ]);
  });
  it("écartée, elle ne revient qu'avec du nouveau", () => {
    const refusedAt = day(10);
    const old = { titled: true, filed: true, roles: [{ label: "Coach", since: day(1) }], mentions: days(1, 9), refusedAt };
    expect(proposeProjects([facts(old)], "Lou")).toEqual([]);
    expect(proposeProjects([facts({ ...old, mentions: days(11, 9) })], "Lou")).toEqual([]);
    expect(proposeProjects([facts({ ...old, mentions: days(11, 10) })], "Lou")).toHaveLength(1);
    expect(proposeProjects([facts({ ...old, roles: [{ label: "Sponsor", since: day(11) }] })], "Lou")[0]!.reasons).toEqual([
      "Lou : Sponsor",
    ]);
  });
});
