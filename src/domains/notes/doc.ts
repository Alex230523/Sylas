import { z } from "zod";

/**
 * Le document à blocs d'une note (ADR 0032) : le format JSON de ProseMirror,
 * que produit l'éditeur TipTap du navigateur. Le cœur ne fait JAMAIS
 * confiance à ce JSON : il est revalidé ici, type de bloc par type de bloc,
 * avant d'être enregistré ou affiché.
 *
 * - seuls les blocs et marques ci-dessous existent (un « image » ou un
 *   « iframe » glissé par un autre client est refusé) ;
 * - un lien n'accepte que http, https, mailto ou une adresse interne
 *   (« /taches/… ») : jamais `javascript:` ;
 * - une mention [[…]] vise un élément de SYLAS par son identifiant.
 *
 * Fonctions pures : texte brut, mentions, document depuis un texte.
 */
export const MAX_DOC_NODES = 20_000;
export const MAX_DOC_DEPTH = 24;

export type DocMark = { type: string; attrs?: Record<string, unknown> };
export type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: DocMark[];
};
export type NoteDoc = DocNode & { type: "doc" };

const BLOCKS = new Set([
  "doc",
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "taskList",
  "taskItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "hardBreak",
  "text",
  "mention",
]);
const MARKS = new Set(["bold", "italic", "strike", "code", "underline", "link"]);

/** Adresse acceptée dans un lien : web, courriel, ou chemin interne de SYLAS. */
export function isSafeHref(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  if (/^\/(?!\/)[^\s]*$/.test(value)) return true;
  return /^(https?:\/\/|mailto:)[^\s]+$/i.test(value);
}

const uuid = z.uuid();

function cleanAttrs(node: DocNode): Record<string, unknown> | undefined | null {
  const attrs = node.attrs ?? {};
  switch (node.type) {
    case "heading": {
      const level = Number(attrs.level);
      return Number.isInteger(level) && level >= 1 && level <= 3 ? { level } : null;
    }
    case "orderedList": {
      const start = attrs.start === undefined || attrs.start === null ? 1 : Number(attrs.start);
      return Number.isInteger(start) && start >= 0 && start <= 100_000 ? { start } : null;
    }
    case "taskItem":
      return { checked: attrs.checked === true };
    case "codeBlock": {
      const language = attrs.language;
      return { language: typeof language === "string" && /^[a-z0-9+#-]{1,20}$/i.test(language) ? language : null };
    }
    case "mention": {
      if (!uuid.safeParse(attrs.id).success) return null;
      const label = typeof attrs.label === "string" ? attrs.label.slice(0, 300) : null;
      return { id: attrs.id, label };
    }
    default:
      return undefined;
  }
}

function cleanMarks(marks: unknown): DocMark[] | undefined | null {
  if (marks === undefined) return undefined;
  if (!Array.isArray(marks) || marks.length > 10) return null;
  const out: DocMark[] = [];
  for (const mark of marks as DocMark[]) {
    if (!mark || typeof mark.type !== "string" || !MARKS.has(mark.type)) return null;
    if (mark.type === "link") {
      if (!isSafeHref(mark.attrs?.href)) return null;
      out.push({ type: "link", attrs: { href: mark.attrs!.href } });
    } else out.push({ type: mark.type });
  }
  return out.length ? out : undefined;
}

/**
 * Valide et nettoie un document reçu (garde seulement les champs connus).
 * Lève une erreur lisible si quelque chose n'est pas permis.
 */
export function parseNoteDoc(input: unknown): NoteDoc {
  let count = 0;
  const walk = (raw: unknown, depth: number): DocNode => {
    if (++count > MAX_DOC_NODES) throw new Error("note trop longue (trop de blocs)");
    if (depth > MAX_DOC_DEPTH) throw new Error("note trop imbriquée");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("bloc mal formé");
    const node = raw as DocNode;
    if (typeof node.type !== "string" || !BLOCKS.has(node.type))
      throw new Error(`bloc non pris en charge : ${String(node.type).slice(0, 30)}`);
    if (node.type === "doc" && depth > 0) throw new Error("document imbriqué");
    const out: DocNode = { type: node.type };
    const attrs = cleanAttrs(node);
    if (attrs === null) throw new Error(`attributs invalides (${node.type})`);
    if (attrs) out.attrs = attrs;
    if (node.type === "text") {
      if (typeof node.text !== "string" || !node.text.length || node.text.length > 100_000) throw new Error("texte mal formé");
      out.text = node.text;
      const marks = cleanMarks(node.marks);
      if (marks === null) throw new Error("mise en forme non prise en charge");
      if (marks) out.marks = marks;
      return out;
    }
    if (node.content !== undefined) {
      if (!Array.isArray(node.content)) throw new Error("contenu mal formé");
      if (node.content.length) out.content = node.content.map((child) => walk(child, depth + 1));
    }
    return out;
  };
  const doc = walk(input, 0);
  if (doc.type !== "doc") throw new Error("le document doit commencer par « doc »");
  if (!doc.content?.length) doc.content = [{ type: "paragraph" }];
  return doc as NoteDoc;
}

export const noteDocSchema = z.unknown().transform((value, ctx) => {
  try {
    return parseNoteDoc(value);
  } catch (error) {
    ctx.addIssue({ code: "custom", message: (error as Error).message });
    return z.NEVER;
  }
});

export function emptyDoc(): NoteDoc {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

/** Un texte (paragraphes séparés par des lignes vides) devenu document. */
export function textToDoc(text: string): NoteDoc {
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paragraphs.length) return emptyDoc();
  return {
    type: "doc",
    content: paragraphs.map((p) => ({
      type: "paragraph",
      content: p
        .split("\n")
        .flatMap((line, i) => [
          ...(i ? [{ type: "hardBreak" } as DocNode] : []),
          ...(line ? [{ type: "text", text: line } as DocNode] : []),
        ]),
    })),
  };
}

/** Helpers pour composer un document côté serveur (modèles, compte rendu). */
export const nodes = {
  heading: (level: 1 | 2 | 3, text: string): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] }),
  paragraph: (text?: string): DocNode => (text ? { type: "paragraph", content: [{ type: "text", text }] } : { type: "paragraph" }),
  bullets: (items: string[]): DocNode => ({
    type: "bulletList",
    content: items.map((text) => ({ type: "listItem", content: [nodes.paragraph(text)] })),
  }),
  tasks: (items: string[]): DocNode => ({
    type: "taskList",
    content: items.map((text) => ({ type: "taskItem", attrs: { checked: false }, content: [nodes.paragraph(text)] })),
  }),
};

const BLOCK_BREAK = new Set(["paragraph", "heading", "listItem", "taskItem", "blockquote", "codeBlock", "horizontalRule"]);

/** Texte brut d'un document : un bloc par ligne, mentions par leur libellé. */
export function docText(doc: DocNode): string {
  const parts: string[] = [];
  const walk = (node: DocNode) => {
    if (node.type === "text") parts.push(node.text ?? "");
    else if (node.type === "mention") parts.push(String(node.attrs?.label ?? ""));
    else if (node.type === "hardBreak") parts.push("\n");
    if (node.type === "taskItem") parts.push(node.attrs?.checked ? "[x] " : "[ ] ");
    for (const child of node.content ?? []) walk(child);
    if (BLOCK_BREAK.has(node.type)) parts.push("\n");
  };
  walk(doc);
  return parts
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Identifiants des éléments mentionnés ([[liens]]), sans doublon, dans l'ordre. */
export function docMentions(doc: DocNode): string[] {
  const seen = new Set<string>();
  const walk = (node: DocNode) => {
    if (node.type === "mention" && typeof node.attrs?.id === "string") seen.add(node.attrs.id);
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return [...seen];
}

/** Ajoute des blocs à la fin d'un document (compte rendu d'un mémo). */
export function appendBlocks(doc: NoteDoc, blocks: DocNode[]): NoteDoc {
  const content = (doc.content ?? []).filter((n, i, all) => !(i === all.length - 1 && n.type === "paragraph" && !n.content?.length));
  return { type: "doc", content: [...content, ...blocks] };
}

/** Nombre de mots (pour la liste des notes). */
export function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

/** Résumé de l'élément : le début du texte, coupé à un mot. */
export function excerpt(text: string, max = 280): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).trimEnd()}…`;
}
