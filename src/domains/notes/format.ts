import { nodes, type NoteDoc } from "./doc";

/**
 * Modèles de notes fournis par SYLAS, catégories proposées et découpage du
 * texte pour la recherche par le sens. Fonctions pures.
 *
 * Alex peut aussi faire de n'importe quelle note un modèle à lui
 * (`is_template`) : les deux listes s'affichent ensemble.
 */
export const BUILTIN_TEMPLATES = {
  reunion: {
    title: "Réunion",
    category: "Réunion",
    body: (): NoteDoc => ({
      type: "doc",
      content: [
        nodes.heading(2, "Participants"),
        nodes.bullets([""]),
        nodes.heading(2, "Ordre du jour"),
        nodes.bullets([""]),
        nodes.heading(2, "Notes"),
        nodes.paragraph(),
        nodes.heading(2, "Décisions"),
        nodes.bullets([""]),
        nodes.heading(2, "À faire"),
        nodes.tasks([""]),
      ],
    }),
  },
  lecture: {
    title: "Lecture",
    category: "Lecture",
    body: (): NoteDoc => ({
      type: "doc",
      content: [
        nodes.heading(2, "Source"),
        nodes.paragraph(),
        nodes.heading(2, "Idées principales"),
        nodes.bullets([""]),
        nodes.heading(2, "Citations"),
        { type: "blockquote", content: [nodes.paragraph()] },
        nodes.heading(2, "Ce que j'en retiens"),
        nodes.paragraph(),
      ],
    }),
  },
  projet: {
    title: "Projet",
    category: "Projet",
    body: (): NoteDoc => ({
      type: "doc",
      content: [
        nodes.heading(2, "Objectif"),
        nodes.paragraph(),
        nodes.heading(2, "Contexte"),
        nodes.paragraph(),
        nodes.heading(2, "Prochaines étapes"),
        nodes.tasks([""]),
      ],
    }),
  },
  idee: {
    title: "Idée",
    category: "Idée",
    body: (): NoteDoc => ({
      type: "doc",
      content: [nodes.heading(2, "L'idée"), nodes.paragraph(), nodes.heading(2, "Pourquoi"), nodes.paragraph()],
    }),
  },
} as const;

export type BuiltinTemplate = keyof typeof BUILTIN_TEMPLATES;
export const BUILTIN_TEMPLATE_IDS = Object.keys(BUILTIN_TEMPLATES) as [BuiltinTemplate, ...BuiltinTemplate[]];

export function isBuiltinTemplate(value: string): value is BuiltinTemplate {
  return Object.hasOwn(BUILTIN_TEMPLATES, value);
}

/** Catégories proposées (Alex peut en écrire d'autres). */
export const SUGGESTED_CATEGORIES = ["Réunion", "Projet", "Lecture", "Idée", "Ressource", "Finance", "Équipe", "Client"] as const;

/** Taille visée d'un morceau de texte pour les empreintes (caractères), et chevauchement. */
export const CHUNK_SIZE = 900;
export const CHUNK_OVERLAP = 120;
export const MAX_CHUNKS = 200;

/**
 * Coupe un texte en morceaux d'environ CHUNK_SIZE caractères, de préférence
 * entre deux paragraphes, sinon entre deux phrases, sinon entre deux mots.
 * Chaque morceau reprend la fin du précédent (le sens d'une phrase coupée
 * n'est pas perdu).
 */
export function chunkText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  const clean = text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length && chunks.length < MAX_CHUNKS) {
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) {
      const window = clean.slice(start, end);
      const breaks = [
        window.lastIndexOf("\n\n"),
        window.lastIndexOf("\n"),
        Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! ")),
        window.lastIndexOf(" "),
      ];
      const at = breaks.find((b) => b > size * 0.5);
      if (at !== undefined && at > 0) end = start + at + 1;
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
    // Reprendre au début d'un mot.
    const space = clean.indexOf(" ", start);
    if (space !== -1 && space < end) start = space + 1;
  }
  return chunks;
}

/**
 * Note rapide du cockpit (17 décembre) : « #prêt » désigne le projet (par son
 * identifiant ou son nom, sans accents ni majuscules), la première ligne est le
 * titre, le reste le texte ; une seule ligne trop longue reste aussi en texte.
 */
export function splitQuickNote(
  raw: string,
  contexts: readonly { id: string; label: string }[],
): { title: string; text: string; contextId: string | null } {
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  let contextId: string | null = null;
  const text = raw
    .replace(/(^|\s)#([\p{L}\p{N}-]+)/gu, (match, space: string, tag: string) => {
      const found = contexts.find((c) => fold(c.id) === fold(tag) || fold(c.label) === fold(tag));
      if (!found || contextId) return match;
      contextId = found.id;
      return space;
    })
    .trim();
  const [first = "", ...rest] = text.split("\n");
  const title = first.trim().slice(0, 120) || "Note rapide";
  return { title, text: rest.join("\n").trim() || (first.length > 120 ? first.trim() : ""), contextId };
}
