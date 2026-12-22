import {
  plainText,
  replaceRange,
  sliceRuns,
  isTextBlock,
  type ComposeBlock,
  type ComposeDoc,
  type Run,
  type TableBlock,
  type TextBlock,
} from "./compose-doc";

/**
 * Les gestes de l'éditeur de rédaction (Communication V7, 11.2), en fonctions pures sur le document : Entrée qui
 * coupe un bloc, Retour arrière qui fusionne, sortie d'une liste, changement de style de bloc, commandes « / »,
 * tableau. L'écran ne fait que les appeler et remettre le curseur là où elles le disent ; tout se teste sans
 * navigateur.
 */
export type Caret = { id: string; offset: number };
export type Step = { doc: ComposeDoc; caret?: Caret; select?: string; message?: string };

const replaceAt = (doc: ComposeDoc, index: number, count: number, ...blocks: ComposeBlock[]): ComposeDoc => {
  const next = [...doc.blocks];
  next.splice(index, count, ...blocks);
  return { ...doc, blocks: next };
};
const indexOf = (doc: ComposeDoc, id: string) => doc.blocks.findIndex((b) => b.id === id);

/** Le bloc qui suit une coupure : une liste continue, le reste reprend en texte courant. */
function continuation(block: TextBlock, id: string, runs: Run[]): TextBlock {
  if (block.type === "list-item") return { id, type: "list-item", ordered: block.ordered, indent: block.indent, runs };
  return { id, type: "paragraph", runs };
}

/** Entrée dans un bloc de texte. Sur un élément de liste vide : on sort de la liste (ou on remonte d'un niveau). */
export function splitBlock(doc: ComposeDoc, id: string, start: number, end: number, newId: () => string): Step {
  const index = indexOf(doc, id);
  const block = doc.blocks[index];
  if (!block || !isTextBlock(block)) return { doc };
  const length = plainText(block.runs).length;
  if (block.type === "list-item" && length === 0) {
    if (block.indent > 0) return { doc: replaceAt(doc, index, 1, { ...block, indent: block.indent - 1 }), caret: { id, offset: 0 } };
    return { doc: replaceAt(doc, index, 1, { id, type: "paragraph", runs: [] }), caret: { id, offset: 0 }, message: "Fin de la liste." };
  }
  const left = sliceRuns(block.runs, 0, start);
  const right = sliceRuns(block.runs, end, length);
  const id2 = newId();
  // Entrée au début d'un titre ou d'une citation : la ligne vide se crée au-dessus, le bloc garde son style.
  if (start === 0 && end === 0 && length > 0 && block.type !== "list-item" && block.type !== "paragraph") {
    return { doc: replaceAt(doc, index, 0, { id: id2, type: "paragraph", runs: [] }), caret: { id, offset: 0 } };
  }
  return {
    doc: replaceAt(doc, index, 1, { ...block, runs: left }, continuation(block, id2, right)),
    caret: { id: id2, offset: 0 },
  };
}

/** Retour arrière au début d'un bloc. */
export function backspaceAtStart(doc: ComposeDoc, id: string): Step {
  const index = indexOf(doc, id);
  const block = doc.blocks[index];
  if (!block || !isTextBlock(block)) return { doc };
  // D'abord retirer le style du bloc (titre, liste, citation, encadré) : le texte reste.
  if (block.type === "list-item" && block.indent > 0)
    return { doc: replaceAt(doc, index, 1, { ...block, indent: block.indent - 1 }), caret: { id, offset: 0 } };
  if (block.type !== "paragraph" || block.align)
    return { doc: replaceAt(doc, index, 1, { id, type: "paragraph", runs: block.runs }), caret: { id, offset: 0 } };
  const previous = doc.blocks[index - 1];
  if (!previous) return { doc };
  if (previous.type === "divider") return { doc: replaceAt(doc, index - 1, 1), caret: { id, offset: 0 }, message: "Séparateur supprimé." };
  if (!isTextBlock(previous)) {
    // Un bouton ou un tableau ne fusionne pas : un paragraphe vide disparaît, sinon on sélectionne le bloc.
    if (plainText(block.runs).length === 0) return { doc: replaceAt(doc, index, 1), select: previous.id };
    return { doc, select: previous.id };
  }
  const offset = plainText(previous.runs).length;
  return {
    doc: replaceAt(doc, index - 1, 2, { ...previous, runs: replaceRange(previous.runs, offset, offset, block.runs) }),
    caret: { id: previous.id, offset },
  };
}

/** Suppr à la fin d'un bloc : on fusionne le suivant, ou on retire le séparateur qui suit. */
export function deleteAtEnd(doc: ComposeDoc, id: string): Step {
  const index = indexOf(doc, id);
  const block = doc.blocks[index];
  const next = doc.blocks[index + 1];
  if (!block || !isTextBlock(block) || !next) return { doc };
  const offset = plainText(block.runs).length;
  if (next.type === "divider") return { doc: replaceAt(doc, index + 1, 1), caret: { id, offset }, message: "Séparateur supprimé." };
  if (!isTextBlock(next)) return { doc, select: next.id };
  return {
    doc: replaceAt(doc, index, 2, { ...block, runs: replaceRange(block.runs, offset, offset, next.runs) }),
    caret: { id, offset },
  };
}

export type BlockStyle = "paragraph" | "h1" | "h2" | "bullet" | "numbered" | "quote" | "callout";

export const BLOCK_STYLES: { value: BlockStyle; label: string }[] = [
  { value: "paragraph", label: "Texte courant" },
  { value: "h1", label: "Titre" },
  { value: "h2", label: "Sous-titre" },
  { value: "bullet", label: "Liste à puces" },
  { value: "numbered", label: "Liste numérotée" },
  { value: "quote", label: "Citation" },
  { value: "callout", label: "Encadré" },
];

export function styleOf(block: ComposeBlock): BlockStyle | null {
  switch (block.type) {
    case "paragraph":
      return "paragraph";
    case "heading":
      return block.level === 1 ? "h1" : "h2";
    case "list-item":
      return block.ordered ? "numbered" : "bullet";
    case "quote":
    case "callout":
      return block.type;
    default:
      return null;
  }
}

/** Change le style d'un bloc de texte sans toucher à son texte. Rappeler la même liste en sort. */
export function setBlockStyle(doc: ComposeDoc, id: string, style: BlockStyle): ComposeDoc {
  const index = indexOf(doc, id);
  const block = doc.blocks[index];
  if (!block || !isTextBlock(block)) return doc;
  const runs = block.runs;
  const align = block.type === "paragraph" || block.type === "heading" ? block.align : undefined;
  const keep = align ? { align } : {};
  const current = styleOf(block);
  const target: BlockStyle = (style === "bullet" || style === "numbered") && current === style ? "paragraph" : style;
  const next: TextBlock =
    target === "paragraph"
      ? { id, type: "paragraph", runs, ...keep }
      : target === "h1" || target === "h2"
        ? { id, type: "heading", level: target === "h1" ? 1 : 2, runs, ...keep }
        : target === "bullet" || target === "numbered"
          ? { id, type: "list-item", ordered: target === "numbered", indent: block.type === "list-item" ? block.indent : 0, runs }
          : target === "quote"
            ? { id, type: "quote", runs }
            : { id, type: "callout", runs, ...(block.type === "callout" && block.title ? { title: block.title } : {}) };
  return replaceAt(doc, index, 1, next);
}

/** Alignement d'un paragraphe ou d'un titre ; « gauche » est l'alignement par défaut et ne s'écrit pas. */
export function setAlign(doc: ComposeDoc, id: string, align: "left" | "center" | "right"): ComposeDoc {
  const index = indexOf(doc, id);
  const block = doc.blocks[index];
  if (!block || (block.type !== "paragraph" && block.type !== "heading")) return doc;
  const { align: _old, ...rest } = block;
  return replaceAt(doc, index, 1, align === "left" ? rest : { ...rest, align });
}

/** Tab et Maj+Tab dans une liste : trois niveaux d'indentation au plus. */
export function indentItem(doc: ComposeDoc, id: string, delta: 1 | -1): ComposeDoc | null {
  const index = indexOf(doc, id);
  const block = doc.blocks[index];
  if (!block || block.type !== "list-item") return null;
  const indent = Math.min(3, Math.max(0, block.indent + delta));
  if (indent === block.indent) return null;
  return replaceAt(doc, index, 1, { ...block, indent });
}

// ── Commandes « / » ─────────────────────────────────────────────────────────────────────────

export type SlashCommand = { key: string; label: string; hint: string; words: string[] };

export const SLASH_COMMANDS: SlashCommand[] = [
  { key: "bouton", label: "Bouton", hint: "Un lien cliquable mis en avant", words: ["bouton", "lien", "action"] },
  { key: "h1", label: "Titre", hint: "Grand titre de section", words: ["titre", "h1"] },
  { key: "h2", label: "Sous-titre", hint: "Titre de second niveau", words: ["sous-titre", "soustitre", "h2"] },
  { key: "bullet", label: "Liste à puces", hint: "Points sans ordre", words: ["liste", "puces", "points"] },
  { key: "numbered", label: "Liste numérotée", hint: "Étapes dans l'ordre", words: ["liste", "numérotée", "numerotee", "étapes"] },
  { key: "quote", label: "Citation", hint: "Un passage cité", words: ["citation", "citer"] },
  { key: "callout", label: "Encadré", hint: "Une information à ne pas manquer", words: ["encadré", "encadre", "note", "info"] },
  { key: "table", label: "Tableau", hint: "Lignes et colonnes simples", words: ["tableau", "table"] },
  { key: "image", label: "Image", hint: "Une image dans le texte, jointe au mail", words: ["image", "photo"] },
  { key: "divider", label: "Séparateur", hint: "Un trait entre deux parties", words: ["séparateur", "separateur", "trait", "ligne"] },
  { key: "paragraph", label: "Texte courant", hint: "Retour au texte normal", words: ["texte", "paragraphe"] },
];

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * Le texte du bloc est-il une commande en cours ? Seulement « / » en tout premier caractère d'un bloc qui ne contient
 * rien d'autre que des lettres : une adresse (« https://… », « /dossier/fichier ») ou une date (« 12/03 ») n'ouvre
 * jamais le menu.
 */
export function slashQuery(text: string): string | null {
  const m = /^\/([\p{L}-]{0,20})$/u.exec(text);
  return m ? m[1]! : null;
}

export function filterSlash(query: string): SlashCommand[] {
  const q = fold(query);
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter((c) => fold(c.label).includes(q) || c.words.some((w) => fold(w).startsWith(q)));
}

// ── Tableau ─────────────────────────────────────────────────────────────────────────────────

export const TABLE_LIMITS = { rows: 30, columns: 8 } as const;

export const newTable = (id: string): TableBlock => ({
  id,
  type: "table",
  header: true,
  rows: [
    ["", ""],
    ["", ""],
  ],
});

export function tableAddRow(t: TableBlock, at = t.rows.length): TableBlock {
  if (t.rows.length >= TABLE_LIMITS.rows) return t;
  const rows = [...t.rows];
  rows.splice(
    at,
    0,
    t.rows[0]!.map(() => ""),
  );
  return { ...t, rows };
}
export function tableRemoveRow(t: TableBlock, at: number): TableBlock {
  if (t.rows.length <= 1) return t;
  return { ...t, rows: t.rows.filter((_, i) => i !== at) };
}
export function tableAddColumn(t: TableBlock, at = t.rows[0]!.length): TableBlock {
  if (t.rows[0]!.length >= TABLE_LIMITS.columns) return t;
  return { ...t, rows: t.rows.map((r) => [...r.slice(0, at), "", ...r.slice(at)]) };
}
export function tableRemoveColumn(t: TableBlock, at: number): TableBlock {
  if (t.rows[0]!.length <= 1) return t;
  return { ...t, rows: t.rows.map((r) => r.filter((_, i) => i !== at)) };
}
export function tableSetCell(t: TableBlock, row: number, column: number, value: string): TableBlock {
  return { ...t, rows: t.rows.map((r, i) => (i === row ? r.map((c, j) => (j === column ? value : c)) : r)) };
}
