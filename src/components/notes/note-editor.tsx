"use client";

import { Extension, type Editor, type JSONContent } from "@tiptap/core";
import Mention from "@tiptap/extension-mention";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { PluginKey } from "@tiptap/pm/state";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Suggestion from "@tiptap/suggestion";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../use-api";
import { suggestionPopup, type PopupItem } from "./suggestion-popup";

/**
 * Éditeur à blocs des notes (lot 7, ADR 0032) : TipTap, sans bibliothèque
 * d'interface (barre d'outils et listes aux couleurs de SYLAS).
 *
 * - « / » ouvre les blocs (titres, listes, cases à cocher, citation, code…) ;
 * - « [[ » ouvre la recherche d'un élément de SYLAS : la mention devient un
 *   lien vers lui, et le serveur en fait un lien « Mentionne » (rétroliens) ;
 * - enregistrement automatique 1,5 s après la dernière frappe, et au départ
 *   de la page ; le serveur revalide tout le document (doc.ts).
 */
type Command = PopupItem & { run: (editor: Editor) => void };

const COMMANDS: Command[] = [
  { label: "Titre 1", hint: "#", run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { label: "Titre 2", hint: "##", run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: "Titre 3", hint: "###", run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { label: "Liste à puces", hint: "-", run: (e) => e.chain().focus().toggleBulletList().run() },
  { label: "Liste numérotée", hint: "1.", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { label: "Cases à cocher", hint: "[ ]", run: (e) => e.chain().focus().toggleTaskList().run() },
  { label: "Citation", hint: ">", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { label: "Code", hint: "```", run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { label: "Séparateur", hint: "---", run: (e) => e.chain().focus().setHorizontalRule().run() },
  { label: "Lien vers un élément", hint: "[[", run: (e) => e.chain().focus().insertContent("[[").run() },
];

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const SlashCommands = Extension.create({
  name: "slashCommands",
  addProseMirrorPlugins() {
    return [
      Suggestion<Command, Command>({
        editor: this.editor,
        pluginKey: new PluginKey("slashCommands"),
        char: "/",
        items: ({ query }) => COMMANDS.filter((c) => fold(c.label).includes(fold(query))),
        command: ({ editor, range, props }) => {
          editor.chain().focus().deleteRange(range).run();
          props.run(editor);
        },
        render: suggestionPopup<Command>("Aucun bloc de ce nom"),
      }),
    ];
  },
});

type MentionItem = PopupItem & { id: string };

async function mentionItems(query: string): Promise<MentionItem[]> {
  try {
    const { items } = await api<{ items: { id: string; label: string; kind: string }[] }>(
      `/api/notes/mentions?q=${encodeURIComponent(query)}`,
    );
    return items.map((i) => ({ id: i.id, label: i.label, hint: i.kind }));
  } catch {
    return [];
  }
}

export type NoteDraft = { title: string; body: JSONContent; category: string | null };

export function NoteEditor({
  noteId,
  initial,
  categories,
  readOnly = false,
}: {
  noteId: string;
  initial: NoteDraft;
  categories: string[];
  readOnly?: boolean;
}) {
  const [title, setTitle] = useState(initial.title);
  const [category, setCategory] = useState(initial.category ?? "");
  const [status, setStatus] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ title, category });
  useEffect(() => {
    latest.current = { title, category };
  }, [title, category]);

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          protocols: ["http", "https", "mailto"],
          isAllowedUri: (url) => /^(https?:\/\/|mailto:|\/(?!\/))/i.test(url),
        },
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
        // Le libellé par défaut de TipTap est en anglais (« Task item checkbox for… »).
        a11y: { checkboxLabel: (node, checked) => `${checked ? "Fait" : "À faire"} : ${node.textContent || "case vide"}` },
      }),
      Placeholder.configure({ placeholder: "Écris, « / » pour un bloc, « [[ » pour relier un élément…" }),
      Mention.configure({
        renderHTML: ({ node }) => [
          "a",
          { href: `/elements/${String(node.attrs.id)}`, class: "mention", "data-id": String(node.attrs.id) },
          `[[${String(node.attrs.label ?? "…")}]]`,
        ],
        renderText: ({ node }) => `[[${String(node.attrs.label ?? "")}]]`,
        suggestion: {
          char: "[[",
          allowSpaces: true,
          items: ({ query }) => mentionItems(query),
          render: suggestionPopup<MentionItem>("Aucun élément trouvé"),
        },
      }),
      SlashCommands,
    ],
    content: initial.body,
    editorProps: { attributes: { class: "editor-body", "aria-label": "Contenu de la note", role: "textbox", "aria-multiline": "true" } },
    onUpdate: () => schedule(),
  });

  const save = useCallback(async () => {
    if (!editor || readOnly) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setStatus("saving");
    try {
      await api(`/api/notes/${noteId}`, {
        method: "PATCH",
        body: {
          title: latest.current.title.trim() || "Sans titre",
          category: latest.current.category.trim() || null,
          body: editor.getJSON(),
        },
      });
      setStatus("saved");
      setMessage(`Enregistré à ${new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit" }).format(new Date())}`);
    } catch (error) {
      setStatus("error");
      setMessage((error as Error).message);
    }
  }, [editor, noteId, readOnly]);

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  function schedule() {
    setStatus("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveRef.current(), 1500);
  }

  // Une note modifiée ne se perd pas en quittant la page.
  useEffect(() => {
    const flush = () => {
      if (timer.current) void saveRef.current();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const active = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            strike: e.isActive("strike"),
            code: e.isActive("code"),
            h2: e.isActive("heading", { level: 2 }),
            h3: e.isActive("heading", { level: 3 }),
            bullet: e.isActive("bulletList"),
            ordered: e.isActive("orderedList"),
            task: e.isActive("taskList"),
            quote: e.isActive("blockquote"),
            link: e.isActive("link"),
          }
        : null,
  });

  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");

  // Le nom accessible commence par le texte visible (« T2 : Titre 2 ») : WCAG 2.5.3, la commande vocale dit ce qu'on lit à l'écran
  // (axe ignore ce qui est entre parenthèses, d'où les deux-points).
  const tool = (label: string, on: boolean | undefined, run: () => void, text: string) => {
    const name = /[\p{L}\p{N}]{2}|\d/u.test(text) && !label.includes(text) ? `${text} : ${label}` : label;
    return (
      <button
        type="button"
        className="tool"
        aria-pressed={Boolean(on)}
        title={label}
        aria-label={name}
        onClick={run}
        disabled={readOnly || !editor}
      >
        {text}
      </button>
    );
  };

  return (
    <div className="stack">
      <div className="form-grid">
        <label className="field" style={{ gridColumn: "span 2" }}>
          <span>Titre</span>
          <input
            className="input note-title"
            value={title}
            maxLength={300}
            readOnly={readOnly}
            onChange={(e) => {
              setTitle(e.target.value);
              schedule();
            }}
          />
        </label>
        <label className="field">
          <span>Catégorie</span>
          <input
            className="input"
            list="note-categories"
            value={category}
            maxLength={60}
            readOnly={readOnly}
            onChange={(e) => {
              setCategory(e.target.value);
              schedule();
            }}
          />
          <datalist id="note-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>

      {!readOnly && editor && (
        <div className="editor-toolbar" role="toolbar" aria-label="Mise en forme">
          {tool("Gras", active?.bold, () => editor.chain().focus().toggleBold().run(), "G")}
          {tool("Italique", active?.italic, () => editor.chain().focus().toggleItalic().run(), "I")}
          {tool("Barré", active?.strike, () => editor.chain().focus().toggleStrike().run(), "S")}
          {tool("Code", active?.code, () => editor.chain().focus().toggleCode().run(), "<>")}
          <span className="tool-sep" aria-hidden="true" />
          {tool("Titre 2", active?.h2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "T2")}
          {tool("Titre 3", active?.h3, () => editor.chain().focus().toggleHeading({ level: 3 }).run(), "T3")}
          {tool("Liste à puces", active?.bullet, () => editor.chain().focus().toggleBulletList().run(), "•")}
          {tool("Liste numérotée", active?.ordered, () => editor.chain().focus().toggleOrderedList().run(), "1.")}
          {tool("Cases à cocher", active?.task, () => editor.chain().focus().toggleTaskList().run(), "☐")}
          {tool("Citation", active?.quote, () => editor.chain().focus().toggleBlockquote().run(), "❝")}
          <span className="tool-sep" aria-hidden="true" />
          {tool(
            "Lien web",
            active?.link,
            () => {
              setHref(editor.getAttributes("link").href ?? "https://");
              setLinkOpen((o) => !o);
            },
            "↗",
          )}
          {tool("Lien vers un élément de SYLAS", false, () => editor.chain().focus().insertContent("[[").run(), "[[ ]]")}
        </div>
      )}
      {linkOpen && editor && (
        <form
          className="cluster"
          onSubmit={(e) => {
            e.preventDefault();
            const value = href.trim();
            if (!value || value === "https://") editor.chain().focus().unsetLink().run();
            else editor.chain().focus().extendMarkRange("link").setLink({ href: value }).run();
            setLinkOpen(false);
          }}
        >
          <label className="field" style={{ flex: "1 1 280px" }}>
            <span>Adresse du lien</span>
            <input className="input mono" value={href} onChange={(e) => setHref(e.target.value)} maxLength={2000} />
          </label>
          <button type="submit" className="btn small">
            Poser le lien
          </button>
        </form>
      )}

      <div className="editor">
        <EditorContent editor={editor} />
      </div>

      {!readOnly && (
        <div className="cluster">
          <button type="button" className="btn small" disabled={status === "saving" || status === "saved"} onClick={() => void save()}>
            Enregistrer
          </button>
          <span className={`tiny ${status === "error" ? "warn" : "muted"}`} role="status" aria-live="polite">
            {status === "saving"
              ? "Enregistrement…"
              : status === "dirty"
                ? "Modifications non enregistrées"
                : status === "error"
                  ? `Pas enregistré : ${message}`
                  : message}
          </span>
        </div>
      )}
    </div>
  );
}
