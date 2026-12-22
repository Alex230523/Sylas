import { describe, expect, it } from "vitest";
import {
  checkDoc,
  checkLinkHref,
  hasMark,
  linkExtent,
  normalizeRuns,
  patchRange,
  renderHtml,
  renderText,
  replaceRange,
  toggleMark,
  type ComposeBlock,
  type ComposeDoc,
  type Run,
} from "@/domains/mail/compose-doc";
import {
  backspaceAtStart,
  deleteAtEnd,
  filterSlash,
  indentItem,
  newTable,
  setAlign,
  setBlockStyle,
  slashQuery,
  splitBlock,
  tableAddColumn,
  tableAddRow,
  tableRemoveColumn,
  tableRemoveRow,
} from "@/domains/mail/compose-ops";

/** L'éditeur enrichi (Communication V7, 11.2) : passages stylés, gestes de bloc, commandes « / », rendus. */
const doc = (...blocks: ComposeBlock[]): ComposeDoc => ({ v: 2, blocks });
const p = (id: string, ...runs: Run[]): ComposeBlock => ({ id, type: "paragraph", runs });
let n = 0;
const newId = () => `n-${++n}`;

describe("passages stylés", () => {
  const runs: Run[] = [{ text: "Bonjour tout le monde" }];

  it("gras, italique, souligné, barré se combinent ; le même geste retire le style", () => {
    const bold = toggleMark(runs, 8, 12, "b");
    expect(bold).toEqual([{ text: "Bonjour " }, { text: "tout", b: true }, { text: " le monde" }]);
    const both = toggleMark(bold, 8, 12, "i");
    expect(both[1]).toEqual({ text: "tout", b: true, i: true });
    expect(hasMark(both, 8, 12, "b")).toBe(true);
    expect(hasMark(both, 0, 12, "b")).toBe(false);
    expect(toggleMark(toggleMark(both, 8, 12, "i"), 8, 12, "b")).toEqual(runs);
  });

  it("taille et couleur se posent puis se retirent (retour au style du paragraphe) sans toucher au texte", () => {
    const styled = patchRange(runs, 0, 7, { color: "#b91c1c", size: "large" });
    expect(styled[0]).toEqual({ text: "Bonjour", color: "#b91c1c", size: "large" });
    expect(patchRange(styled, 0, 21, { color: undefined, size: undefined })).toEqual(runs);
  });

  it("un lien a un libellé et une destination distincts ; on le retrouve, le modifie ou le retire sans perdre le texte", () => {
    const linked = replaceRange(runs, 8, 12, [{ text: "l'équipe", href: "https://club.example.test/equipe" }]);
    expect(linkExtent(linked, 10)).toEqual({ start: 8, end: 16, href: "https://club.example.test/equipe" });
    expect(linkExtent(linked, 2)).toBeNull();
    const unlinked = patchRange(linked, 8, 16, { href: undefined });
    expect(normalizeRuns(unlinked)).toEqual([{ text: "Bonjour l'équipe le monde" }]);
    expect(checkLinkHref("mailto:secretariat@example.test").ok).toBe(true);
    expect(checkLinkHref("javascript:alert(1)").ok).toBe(false);
  });
});

describe("gestes de bloc", () => {
  it("Entrée coupe un paragraphe ; dans une liste, l'élément suivant reste dans la liste", () => {
    const step = splitBlock(doc(p("a", { text: "Un deux", b: true })), "a", 2, 3, newId);
    expect(step.doc.blocks).toEqual([
      { id: "a", type: "paragraph", runs: [{ text: "Un", b: true }] },
      { id: step.caret!.id, type: "paragraph", runs: [{ text: "deux", b: true }] },
    ]);
    const list = splitBlock(doc({ id: "l", type: "list-item", ordered: true, indent: 1, runs: [{ text: "Étape" }] }), "l", 5, 5, newId);
    expect(list.doc.blocks[1]).toMatchObject({ type: "list-item", ordered: true, indent: 1, runs: [] });
  });

  it("Entrée sur un élément de liste vide sort de la liste (après avoir remonté les niveaux)", () => {
    const nested = splitBlock(doc({ id: "l", type: "list-item", ordered: false, indent: 1, runs: [] }), "l", 0, 0, newId);
    expect(nested.doc.blocks[0]).toMatchObject({ type: "list-item", indent: 0 });
    const out = splitBlock(nested.doc, "l", 0, 0, newId);
    expect(out.doc.blocks).toEqual([{ id: "l", type: "paragraph", runs: [] }]);
  });

  it("Retour arrière au début retire d'abord le style, puis réunit avec le bloc du dessus", () => {
    const d = doc(p("a", { text: "Haut" }), { id: "h", type: "heading", level: 1, runs: [{ text: "Bas" }] });
    const first = backspaceAtStart(d, "h");
    expect(first.doc.blocks[1]).toEqual({ id: "h", type: "paragraph", runs: [{ text: "Bas" }] });
    const second = backspaceAtStart(first.doc, "h");
    expect(second.doc.blocks).toEqual([{ id: "a", type: "paragraph", runs: [{ text: "HautBas" }] }]);
    expect(second.caret).toEqual({ id: "a", offset: 4 });
  });

  it("un séparateur se supprime au clavier, avant comme après", () => {
    const d = doc(p("a", { text: "x" }), { id: "d", type: "divider" }, p("b", { text: "y" }));
    expect(backspaceAtStart(d, "b").doc.blocks.map((b) => b.id)).toEqual(["a", "b"]);
    expect(deleteAtEnd(d, "a").doc.blocks.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("un tableau ou un bouton ne fusionne jamais avec du texte : il est sélectionné", () => {
    const d = doc(newTable("t"), p("b", { text: "y" }));
    expect(backspaceAtStart(d, "b")).toEqual({ doc: d, select: "t" });
  });

  it("titres, listes, citation et encadré gardent le texte ; rappeler la même liste en sort", () => {
    const d = doc(p("a", { text: "Texte", i: true }));
    const h2 = setBlockStyle(d, "a", "h2");
    expect(h2.blocks[0]).toEqual({ id: "a", type: "heading", level: 2, runs: [{ text: "Texte", i: true }] });
    const list = setBlockStyle(h2, "a", "bullet");
    expect(list.blocks[0]).toMatchObject({ type: "list-item", ordered: false });
    expect(setBlockStyle(list, "a", "bullet").blocks[0]).toMatchObject({ type: "paragraph" });
    expect(setBlockStyle(d, "a", "callout").blocks[0]).toMatchObject({ type: "callout", runs: [{ text: "Texte", i: true }] });
  });

  it("alignement par bloc ; Tab indente une liste sur trois niveaux au plus", () => {
    expect(setAlign(doc(p("a")), "a", "center").blocks[0]).toMatchObject({ align: "center" });
    expect(setAlign(setAlign(doc(p("a")), "a", "center"), "a", "left").blocks[0]).not.toHaveProperty("align");
    let d: ComposeDoc = doc({ id: "l", type: "list-item", ordered: false, indent: 0, runs: [] });
    for (let i = 0; i < 5; i++) d = indentItem(d, "l", 1) ?? d;
    expect(d.blocks[0]).toMatchObject({ indent: 3 });
    expect(indentItem(doc(p("a")), "a", 1)).toBeNull();
  });
});

describe("commandes « / »", () => {
  it("ne s'ouvrent que sur « / » en premier caractère, jamais sur une adresse ou une date", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/tab")).toBe("tab");
    expect(slashQuery("/sous-titre")).toBe("sous-titre");
    for (const text of ["https://club.example.test", "12/03", "/dossier/fichier", "le /titre", "/2026", "/ titre"])
      expect(slashQuery(text)).toBeNull();
  });

  it("filtrent en français, accents ou non", () => {
    expect(filterSlash("bou").map((c) => c.key)).toEqual(["bouton"]);
    expect(filterSlash("separ").map((c) => c.key)).toEqual(["divider"]);
    expect(filterSlash("encadre").map((c) => c.key)).toEqual(["callout"]);
    expect(filterSlash("liste").map((c) => c.key)).toEqual(["bullet", "numbered"]);
    expect(filterSlash("zzz")).toEqual([]);
  });
});

describe("tableau", () => {
  it("ajoute et retire lignes et colonnes, sans descendre sous une case ni dépasser les limites", () => {
    let t = newTable("t");
    t = tableAddColumn(tableAddRow(t));
    expect(t.rows).toHaveLength(3);
    expect(t.rows[0]).toHaveLength(3);
    t = tableRemoveColumn(tableRemoveRow(t, 0), 0);
    expect(t.rows).toHaveLength(2);
    expect(tableRemoveRow({ ...t, rows: [["x"]] }, 0).rows).toEqual([["x"]]);
    let wide = newTable("w");
    for (let i = 0; i < 10; i++) wide = tableAddColumn(wide);
    expect(wide.rows[0]).toHaveLength(8);
    expect(checkDoc(doc(wide)).map((i) => i.level)).toEqual(["warning"]);
  });
});

describe("rendus HTML et texte de la même révision", () => {
  const rich = doc(
    { id: "h", type: "heading", level: 1, runs: [{ text: "Tournoi" }] },
    p(
      "a",
      { text: "Rendez-vous " },
      { text: "samedi", b: true },
      { text: " : " },
      { text: "le plan", href: "https://club.example.test/plan" },
    ),
    { id: "l1", type: "list-item", ordered: true, indent: 0, runs: [{ text: "Arriver" }] },
    { id: "l2", type: "list-item", ordered: true, indent: 1, runs: [{ text: "Badge" }] },
    { id: "l3", type: "list-item", ordered: true, indent: 0, runs: [{ text: "Jouer" }] },
    { id: "q", type: "quote", runs: [{ text: "Citation ajoutée" }] },
    { id: "c", type: "callout", title: "À savoir", runs: [{ text: "Parking gratuit" }] },
    { id: "d", type: "divider" },
    {
      id: "t",
      type: "table",
      header: true,
      rows: [
        ["Heure", "Lieu"],
        ["10 h", "Salle <A>"],
      ],
    },
  );

  it("HTML : balises sûres, lien échappé, aucune trace d'édition", () => {
    const html = renderHtml(rich);
    expect(html).toContain("<h2");
    expect(html).toContain("<strong>samedi</strong>");
    expect(html).toContain('<a href="https://club.example.test/plan"');
    expect(html).toMatch(/<ol[^>]*><li[^>]*>Arriver<\/li><li[^>]*margin-left:24px[^>]*>Badge<\/li>/);
    expect(html).toContain("<blockquote");
    expect(html).toContain("À savoir");
    expect(html).toContain("<hr");
    expect(html).toContain("<th");
    expect(html).toContain("Salle &lt;A&gt;");
    expect(html).not.toMatch(/data-|contenteditable|<script|\bid="/);
  });

  it("texte : lien avec son adresse, liste numérotée par niveau, citation, séparateur, tableau", () => {
    expect(renderText(rich)).toBe(
      [
        "Tournoi",
        "Rendez-vous samedi : le plan (https://club.example.test/plan)",
        "1. Arriver\n   1. Badge\n2. Jouer",
        "> Citation ajoutée",
        "À savoir\nParking gratuit",
        "————————",
        "Heure | Lieu\n--- | ---\n10 h | Salle <A>",
      ].join("\n\n"),
    );
  });

  it("avant l'envoi : un lien non sûr bloque, une couleur peu lisible prévient", () => {
    const issues = checkDoc(doc(p("a", { text: "ici", href: "javascript:x" }, { text: "pâle", color: "#fde68a" })));
    expect(issues.map((i) => i.level)).toEqual(["error", "warning"]);
  });
});
