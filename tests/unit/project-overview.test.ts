import { describe, expect, it } from "vitest";
import { isRoadmapTitle, monthlyTotals, parseRoadmap, techHealth } from "../../src/domains/business/project-overview";
import type { DocNode, NoteDoc } from "../../src/domains/notes/doc";

const text = (t: string): DocNode => ({ type: "text", text: t });
const p = (t: string): DocNode => ({ type: "paragraph", content: [text(t)] });
const h = (t: string): DocNode => ({ type: "heading", attrs: { level: 2 }, content: [text(t)] });
const li = (t: string, ...more: DocNode[]): DocNode => ({ type: "listItem", content: [p(t), ...more] });
const ul = (...items: DocNode[]): DocNode => ({ type: "bulletList", content: items });
const task = (t: string, checked: boolean): DocNode => ({ type: "taskItem", attrs: { checked }, content: [p(t)] });
const doc = (...content: DocNode[]): NoteDoc => ({ type: "doc", content });

describe("feuille de route d'un projet", () => {
  it("reconnaît la note à son titre, sans tenir compte des accents ni de la casse", () => {
    expect(isRoadmapTitle("Feuille de route")).toBe(true);
    expect(isRoadmapTitle("  FEUILLE DE ROUTE ")).toBe(true);
    expect(isRoadmapTitle("Feuille de route 2027")).toBe(false);
  });

  it("lit trois parties et les rend dans l'ordre : en cours, livré, idées", () => {
    const items = parseRoadmap(
      doc(
        p("Mise à jour chaque mois."),
        h("Livré"),
        ul(li("Feuilles de match")),
        h("En cours"),
        ul(li("Statistiques par joueur", ul(li("détail ignoré ici"))), li("  ")),
        h("Idées"),
        p("Application des coachs"),
      ),
    );
    expect(items).toEqual([
      { title: "Statistiques par joueur", state: "doing" },
      { title: "Feuilles de match", state: "done" },
      { title: "Application des coachs", state: "idea" },
    ]);
  });

  it("une case cochée sous « En cours » compte comme livrée ; un titre inconnu arrête la lecture", () => {
    const items = parseRoadmap(
      doc(
        h("En cours"),
        { type: "taskList", content: [task("Export PDF", true), task("Mode hors ligne", false)] },
        h("Divers"),
        ul(li("hors sujet")),
      ),
    );
    expect(items).toEqual([
      { title: "Mode hors ligne", state: "doing" },
      { title: "Export PDF", state: "done" },
    ]);
    expect(parseRoadmap(doc(p("Rien de structuré.")))).toEqual([]);
  });
});

describe("versements par mois", () => {
  it("donne douze mois jusqu'au mois en cours, zéros compris, et passe l'année", () => {
    const months = monthlyTotals(
      [
        { paidOn: "2026-12-03", grossEur: 400 },
        { paidOn: "2026-12-20", grossEur: 100.5 },
        { paidOn: "2026-01-15", grossEur: 250 },
        { paidOn: "2025-12-31", grossEur: 999 },
      ],
      "2026-12-24",
    );
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({ month: "2026-01", totalEur: 250, current: false });
    expect(months[11]).toMatchObject({ month: "2026-12", totalEur: 500.5, current: true });
    expect(months[5]!.totalEur).toBe(0);
    expect(monthlyTotals([], "2027-02-10", 3).map((m) => m.month)).toEqual(["2026-12", "2027-01", "2027-02"]);
  });
});

describe("santé technique", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  const ago = (d: Date) => `il y a ${Math.round((now.getTime() - d.getTime()) / 3_600_000)} h`;

  it("dit l'état de la lecture du hub : à jour, en retard, en panne, jamais lue", () => {
    const tone = (status: string, lastSuccessAt: Date | null) =>
      techHealth({ hub: [{ label: "Prêt", status, lastSuccessAt }], repo: null }, now, ago)[0]!;
    expect(tone("ok", new Date("2026-12-24T09:00:00Z"))).toMatchObject({
      value: "À jour",
      tone: "ok",
      detail: "dernière lecture il y a 3 h",
    });
    expect(tone("ok", new Date("2026-12-22T09:00:00Z"))).toMatchObject({ value: "En retard", tone: "warn" });
    expect(tone("error", new Date("2026-12-24T09:00:00Z"))).toMatchObject({ value: "En panne", tone: "late" });
    expect(tone("never", null)).toMatchObject({ value: "Jamais lue", tone: "unknown" });
  });

  it("dit ce que GitHub a donné, et rien de plus", () => {
    const at = new Date("2026-12-21T12:00:00Z");
    const lines = techHealth(
      {
        hub: [],
        repo: {
          name: "exemple/app",
          read: true,
          failures: 2,
          lastRelease: { title: "v2.4", url: "https://example.test/r", at },
          lastCommit: { title: "Corrige l'export", url: "https://example.test/c", at },
        },
      },
      now,
      ago,
    );
    expect(lines.map((l) => [l.key, l.value, l.tone])).toEqual([
      ["release", "v2.4", "ok"],
      ["commit", "il y a 72 h", "ok"],
      ["ci", "2 échecs", "late"],
    ]);
    const unread = techHealth(
      { hub: [], repo: { name: "exemple/app", read: false, failures: 0, lastRelease: null, lastCommit: null } },
      now,
      ago,
    );
    expect(unread).toEqual([
      { key: "repo", label: "Dépôt GitHub", value: "Pas encore lu", detail: "exemple/app", tone: "unknown", href: null },
    ]);
    expect(techHealth({ hub: [], repo: null }, now, ago)).toEqual([]);
  });
});
