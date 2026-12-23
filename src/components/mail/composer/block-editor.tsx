"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import {
  hasMark,
  isTextBlock,
  linkExtent,
  patchRange,
  plainText,
  replaceRange,
  sliceRuns,
  toggleMark,
  IMAGE_WIDTH,
  type ComposeBlock,
  type ComposeDoc,
  type ImageBlock,
  type Mark,
  type Run,
  type TextBlock,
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
  styleOf,
  type SlashCommand,
  type Step,
} from "@/domains/mail/compose-ops";
import { ButtonPanel, ButtonPreview, emptyButton, type ButtonDraft } from "./button-panel";
import { useEditorAssistant } from "./editor-assistant";
import { FormatBar, LinkPanel, type FormatActions, type FormatState } from "./format-bar";
import { ImageBlockView } from "./image-block";
import { RichBlock } from "./rich-block";
import { TableEditor } from "./table-editor";

/**
 * L'éditeur de la fenêtre de rédaction (Communication V7, 11.1 et 11.2). Le document est une suite de blocs à
 * identifiants stables ; chaque bloc de texte est un champ enrichi (`RichBlock`), les autres (bouton, tableau,
 * séparateur) se sélectionnent. Chaque bloc a sa poignée à six points : glisser vers un trait d'insertion, flèches
 * haut et bas au clavier, ou un toucher qui ouvre Monter / Descendre / Dupliquer / Supprimer. Les manipulations de
 * blocs et de mise en forme se défont une à une ; la frappe garde l'annulation du navigateur.
 */
const newId = () => `b-${Math.random().toString(36).slice(2, 10)}`;

type Panel = { mode: "insert"; at: number; replace: boolean } | { mode: "edit"; id: string };
type Sel = { start: number; end: number };
type LinkEdit = { id: string; start: number; end: number; label: string; href: string; editing: boolean };

const TYPE_LABELS: Record<ComposeBlock["type"], string> = {
  paragraph: "Paragraphe",
  heading: "Titre",
  "list-item": "Élément de liste",
  quote: "Citation",
  callout: "Encadré",
  divider: "Séparateur",
  table: "Tableau",
  button: "Bouton",
  image: "Image",
};
const blockLabel = (b: ComposeBlock, index: number) =>
  `${b.type === "heading" && b.level === 2 ? "Sous-titre" : TYPE_LABELS[b.type]} ${index + 1}`;

/** Le numéro affiché devant un élément de liste numérotée : il suit les éléments voisins de même niveau. */
function listNumbers(blocks: ComposeBlock[]): Map<string, number> {
  const out = new Map<string, number>();
  const counters: number[] = [];
  for (const b of blocks) {
    if (b.type !== "list-item") {
      counters.length = 0;
      continue;
    }
    counters.length = b.indent + 1;
    counters[b.indent] = (counters[b.indent] ?? 0) + 1;
    if (b.ordered) out.set(b.id, counters[b.indent]!);
  }
  return out;
}

/** La largeur d'affichage d'une image : sa largeur réelle, bornée à 600 px (un mail se lit sur 600 px au plus). */
async function naturalWidth(file: File): Promise<number> {
  try {
    const bitmap = await createImageBitmap(file);
    const width = bitmap.width;
    bitmap.close();
    return Math.min(IMAGE_WIDTH.max, Math.max(IMAGE_WIDTH.min, width));
  } catch {
    return IMAGE_WIDTH.max;
  }
}

export type EditorImages = {
  /** Dépose l'image dans le brouillon (pièce « inline ») et rend son identifiant. */
  upload: (file: File) => Promise<string>;
  src: (attachmentId: string) => string;
};

export function BlockEditor({
  doc,
  onChange,
  insertSignal,
  label,
  images,
  toolbarHost,
}: {
  doc: ComposeDoc;
  onChange: (doc: ComposeDoc) => void;
  /** Change à chaque clic sur « Insérer un bouton » dans la barre de rédaction. */
  insertSignal: number;
  label: string;
  images?: EditorImages;
  /** Où poser la barre de mise en forme : la barre du bas de la fenêtre, hors de la zone qui défile. */
  toolbarHost?: HTMLElement | null;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; sel: Sel } | null>(null);
  const [pending, setPending] = useState<{ id: string; sel: Sel } | null>(null);
  const [history, setHistory] = useState<ComposeDoc[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null);
  const [link, setLink] = useState<LinkEdit | null>(null);
  const lastSignal = useRef(insertSignal);
  const lastWasManipulation = useRef(false);
  const refs = useRef(new Map<string, HTMLElement>());
  const imageInput = useRef<HTMLInputElement>(null);
  const imageTarget = useRef<{ at: number; replace: boolean } | null>(null);
  // Le champ n'existe qu'une fois l'image affichée : on attend ce rendu-là, quel que soit le temps qu'il prend.
  const altToFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!altToFocus.current) return;
    const input = document.querySelector<HTMLInputElement>(`#bloc-${altToFocus.current} .image-tools input`);
    if (!input) return;
    altToFocus.current = null;
    input.focus();
  });
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState("");
  // Le document peut changer pendant l'envoi d'une image (on continue d'écrire) : l'insertion part du plus récent.
  const latest = useRef(doc);
  useEffect(() => {
    latest.current = doc;
  }, [doc]);

  const focusedIndex = focus ? doc.blocks.findIndex((b) => b.id === focus.id) : -1;
  const focused = focusedIndex >= 0 ? doc.blocks[focusedIndex]! : null;
  const focusedText = focused && isTextBlock(focused) ? focused : null;

  // « Insérer un bouton » dans la barre : après le bloc où était le curseur.
  useEffect(() => {
    if (insertSignal === lastSignal.current) return;
    lastSignal.current = insertSignal;
    setPanel({ mode: "insert", at: Math.min(focusedIndex + 1, doc.blocks.length), replace: false });
  }, [insertSignal, focusedIndex, doc.blocks.length]);

  /** Une manipulation : gardée pour « Annuler la dernière action ». */
  const manipulate = (next: ComposeDoc, message: string) => {
    setHistory((h) => [...h.slice(-29), doc]);
    lastWasManipulation.current = true;
    onChange(next);
    setAnnounce(message);
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return false;
    setHistory((h) => h.slice(0, -1));
    onChange(previous);
    setAnnounce("Dernière action annulée.");
    return true;
  };
  const assistant = useEditorAssistant({
    doc,
    focus,
    refs,
    manipulate,
    onChange: (next) => {
      lastWasManipulation.current = false;
      onChange(next);
    },
    restore: (id, sel) => setPending({ id, sel }),
  });
  const applyStep = (step: Step, fallback: string) => {
    if (step.doc !== doc) manipulate(step.doc, step.message ?? fallback);
    if (step.caret) setPending({ id: step.caret.id, sel: { start: step.caret.offset, end: step.caret.offset } });
    if (step.select) {
      setSelected(step.select);
      requestAnimationFrame(() => refs.current.get(step.select!)?.focus());
    }
  };
  const replaceBlock = (id: string, block: ComposeBlock) => ({ ...doc, blocks: doc.blocks.map((b) => (b.id === id ? block : b)) });
  const insertAt = (at: number, ...blocks: ComposeBlock[]) => {
    const next = [...doc.blocks];
    next.splice(at, 0, ...blocks);
    return { ...doc, blocks: next };
  };
  const move = (index: number, to: number) => {
    if (to < 0 || to >= doc.blocks.length || to === index) return;
    const blocks = [...doc.blocks];
    const [moved] = blocks.splice(index, 1);
    blocks.splice(to, 0, moved!);
    manipulate({ ...doc, blocks }, to < index ? "Bloc monté." : "Bloc descendu.");
    requestAnimationFrame(() => document.getElementById(`poignee-${moved!.id}`)?.focus());
  };
  const duplicate = (index: number) => {
    const copy = { ...doc.blocks[index]!, id: newId() };
    manipulate(insertAt(index + 1, copy), "Bloc dupliqué.");
    return copy.id;
  };
  const remove = (id: string) => {
    const blocks = doc.blocks.filter((b) => b.id !== id);
    manipulate({ ...doc, blocks: blocks.length ? blocks : [{ id: newId(), type: "paragraph", runs: [] }] }, "Bloc supprimé.");
    setSelected(null);
    setMenuFor(null);
  };

  // ── Images du texte ──────────────────────────────────────────────────────────────────────
  const pickImage = (at: number, replace: boolean) => {
    if (!images) return;
    imageTarget.current = { at, replace };
    setImageError("");
    imageInput.current?.click();
  };
  const insertImage = async (file: File) => {
    const target = imageTarget.current;
    if (!images || !target) return;
    setImageBusy(true);
    setAnnounce("Image en cours d'ajout…");
    try {
      const [attachmentId, width] = await Promise.all([images.upload(file), naturalWidth(file)]);
      const base = latest.current;
      const block: ImageBlock = { id: newId(), type: "image", attachmentId, alt: "", width, align: "left" };
      const blocks = [...base.blocks];
      const at = Math.min(target.at, blocks.length);
      if (target.replace) blocks.splice(at, 1, block);
      else blocks.splice(at, 0, block);
      // Une image en fin de message laisse une ligne où continuer d'écrire.
      if (at >= blocks.length - 1) blocks.push({ id: newId(), type: "paragraph", runs: [] });
      setHistory((h) => [...h.slice(-29), base]);
      lastWasManipulation.current = true;
      onChange({ ...base, blocks });
      setAnnounce("Image insérée : ajoute son texte alternatif.");
      setFocus(null);
      setSelected(block.id);
      altToFocus.current = block.id;
    } catch (error) {
      setImageError((error as Error).message || "L'image n'a pas pu être ajoutée.");
    } finally {
      setImageBusy(false);
      imageTarget.current = null;
    }
  };

  // ── Mise en forme du bloc qui a le curseur ──────────────────────────────────────────────────
  const withRuns = (fn: (runs: Run[], sel: Sel) => Run[], message: string, whole = false) => {
    if (!focusedText || !focus) return;
    const len = plainText(focusedText.runs).length;
    // Taille et couleur sans sélection : tout le bloc.
    const sel = whole && focus.sel.start === focus.sel.end ? { start: 0, end: len } : focus.sel;
    manipulate(replaceBlock(focusedText.id, { ...focusedText, runs: fn(focusedText.runs, sel) }), message);
    setPending({ id: focusedText.id, sel: { ...focus.sel } });
  };
  const MARK_NAMES: Record<Mark, string> = { b: "Gras", i: "Italique", u: "Souligné", s: "Barré" };
  const act: FormatActions = {
    mark: (m) => {
      if (!focusedText || !focus) return;
      if (focus.sel.start === focus.sel.end) {
        // Curseur sans sélection : le navigateur garde le style pour la frappe qui suit.
        const command = { b: "bold", i: "italic", u: "underline", s: "strikeThrough" }[m];
        document.execCommand(command);
        return;
      }
      withRuns((runs, sel) => toggleMark(runs, sel.start, sel.end, m), `${MARK_NAMES[m]} appliqué.`);
    },
    size: (size) => withRuns((runs, sel) => patchRange(runs, sel.start, sel.end, { size }), "Taille changée.", true),
    color: (color) => withRuns((runs, sel) => patchRange(runs, sel.start, sel.end, { color }), "Couleur changée.", true),
    clearStyle: () =>
      withRuns(
        (runs, sel) => patchRange(runs, sel.start, sel.end, { color: undefined, size: undefined }),
        "Style du paragraphe rétabli.",
        true,
      ),
    link: () => {
      if (!focusedText || !focus) return;
      const extent = linkExtent(focusedText.runs, focus.sel.start);
      const start = extent && focus.sel.start === focus.sel.end ? extent.start : focus.sel.start;
      const end = extent && focus.sel.start === focus.sel.end ? extent.end : focus.sel.end;
      setLink({
        id: focusedText.id,
        start,
        end,
        label: plainText(sliceRuns(focusedText.runs, start, end)),
        href: extent?.href ?? "",
        editing: Boolean(extent),
      });
    },
    style: (style) => {
      if (!focusedText || !focus) return;
      manipulate(setBlockStyle(doc, focusedText.id, style), "Style du bloc changé.");
      setPending({ id: focusedText.id, sel: { ...focus.sel } });
    },
    align: (align) => {
      if (!focusedText || !focus) return;
      manipulate(setAlign(doc, focusedText.id, align), "Alignement changé.");
      setPending({ id: focusedText.id, sel: { ...focus.sel } });
    },
    insert: (kind) => {
      const at = focusedIndex >= 0 ? focusedIndex + 1 : doc.blocks.length;
      if (kind === "image") return pickImage(at, false);
      if (kind === "callout" || kind === "quote") {
        // Sur une ligne vide, le bloc change de style ; sinon un nouveau bloc vient après.
        if (focusedText && focusedText.type === "paragraph" && !plainText(focusedText.runs)) {
          manipulate(setBlockStyle(doc, focusedText.id, kind), kind === "quote" ? "Citation insérée." : "Encadré inséré.");
          setPending({ id: focusedText.id, sel: { start: 0, end: 0 } });
          return;
        }
        const block: TextBlock = kind === "quote" ? { id: newId(), type: "quote", runs: [] } : { id: newId(), type: "callout", runs: [] };
        manipulate(insertAt(at, block), kind === "quote" ? "Citation insérée." : "Encadré inséré.");
        setPending({ id: block.id, sel: { start: 0, end: 0 } });
        return;
      }
      const block: ComposeBlock = kind === "table" ? newTable(newId()) : { id: newId(), type: "divider" };
      const after: TextBlock = { id: newId(), type: "paragraph", runs: [] };
      manipulate(
        insertAt(at, block, ...(at >= doc.blocks.length ? [after] : [])),
        kind === "table" ? "Tableau inséré." : "Séparateur inséré.",
      );
      if (kind === "table") requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`#bloc-${block.id} input`)?.focus());
      else if (at >= doc.blocks.length) setPending({ id: after.id, sel: { start: 0, end: 0 } });
    },
  };
  const formatState: FormatState = {
    enabled: Boolean(focusedText),
    marks: {
      b: Boolean(focusedText && focus && hasMark(focusedText.runs, focus.sel.start, focus.sel.end, "b")),
      i: Boolean(focusedText && focus && hasMark(focusedText.runs, focus.sel.start, focus.sel.end, "i")),
      u: Boolean(focusedText && focus && hasMark(focusedText.runs, focus.sel.start, focus.sel.end, "u")),
      s: Boolean(focusedText && focus && hasMark(focusedText.runs, focus.sel.start, focus.sel.end, "s")),
    },
    style: focused ? styleOf(focused) : null,
    align: focused && (focused.type === "paragraph" || focused.type === "heading") ? (focused.align ?? "left") : null,
    inLink: Boolean(focusedText && focus && linkExtent(focusedText.runs, focus.sel.start)),
  };

  // ── Commandes « / » ────────────────────────────────────────────────────────────────────
  const slashFor = (b: TextBlock) => {
    const text = plainText(b.runs);
    const q = slashQuery(text);
    if (q === null || slashDismissed === `${b.id}:${text}` || focus?.id !== b.id) return null;
    const items = filterSlash(q);
    return items.length ? items : null;
  };
  const applySlash = (cmd: SlashCommand, index: number) => {
    const block = doc.blocks[index]!;
    const empty: TextBlock = { id: block.id, type: "paragraph", runs: [] };
    if (cmd.key === "bouton") return setPanel({ mode: "insert", at: index, replace: true });
    if (cmd.key === "image") return pickImage(index, true);
    if (cmd.key === "table" || cmd.key === "divider") {
      const inserted: ComposeBlock = cmd.key === "table" ? newTable(newId()) : { id: newId(), type: "divider" };
      const blocks = [...doc.blocks];
      blocks.splice(index, 1, inserted, empty);
      manipulate({ ...doc, blocks }, cmd.key === "table" ? "Tableau inséré." : "Séparateur inséré.");
      setPending({ id: empty.id, sel: { start: 0, end: 0 } });
      return;
    }
    const cleared = replaceBlock(block.id, empty);
    manipulate(setBlockStyle(cleared, block.id, cmd.key as Parameters<typeof setBlockStyle>[2]), `${cmd.label} : prêt.`);
    setPending({ id: block.id, sel: { start: 0, end: 0 } });
  };

  // ── Glisser-déposer : défilement près des bords du message ────────────────────────────────
  const edgeScroll = (e: DragEvent) => {
    const box = (e.currentTarget as HTMLElement).closest(".composer-body");
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (e.clientY < rect.top + 40) box.scrollTop -= 12;
    else if (e.clientY > rect.bottom - 40) box.scrollTop += 12;
  };

  const numbers = listNumbers(doc.blocks);
  const insertion = (at: number) => <div className={dropAt === at ? "block-drop active" : "block-drop"} aria-hidden="true" />;

  const renderText = (block: TextBlock, index: number) => {
    const slash = slashFor(block);
    const active = slash ? Math.min(slashIndex, slash.length - 1) : 0;
    const kind =
      block.type === "heading"
        ? `rich-h${block.level}`
        : block.type === "list-item"
          ? "rich-li"
          : `rich-${block.type === "paragraph" ? "p" : block.type}`;
    return (
      <div
        className="block-body"
        data-align={block.type === "paragraph" || block.type === "heading" ? block.align : undefined}
        data-indent={block.type === "list-item" ? block.indent : undefined}
        data-marker={block.type === "list-item" ? (block.ordered ? `${numbers.get(block.id)}.` : "•") : undefined}
      >
        {block.type === "callout" && (
          <input
            className="callout-title"
            aria-label={`Titre de l'encadré ${index + 1} (facultatif)`}
            placeholder="Titre (facultatif)"
            maxLength={120}
            value={block.title ?? ""}
            onChange={(e) =>
              onChange(replaceBlock(block.id, { ...block, ...(e.target.value ? { title: e.target.value } : { title: undefined }) }))
            }
          />
        )}
        <RichBlock
          id={block.id}
          runs={block.runs}
          label={blockLabel(block, index)}
          placeholder={index === 0 && doc.blocks.length === 1 ? "Écris ton message… (« / » pour les commandes)" : undefined}
          className={kind}
          selection={pending?.id === block.id ? pending.sel : null}
          registerRef={(el) => {
            if (el) refs.current.set(block.id, el);
            else refs.current.delete(block.id);
          }}
          onRuns={(runs) => {
            lastWasManipulation.current = false;
            setSlashIndex(0);
            onChange(replaceBlock(block.id, { ...block, runs }));
          }}
          onSelect={(start, end) => {
            setFocus({ id: block.id, sel: { start, end } });
            setSelected(null);
          }}
          onPasteRuns={(pasted, start, end) => {
            const runs = replaceRange(block.runs, start, end, pasted);
            const caret = start + plainText(pasted).length;
            manipulate(replaceBlock(block.id, { ...block, runs }), "Texte collé.");
            setPending({ id: block.id, sel: { start: caret, end: caret } });
          }}
          keys={{
            slashKey: (key) => {
              if (!slash) return false;
              if (key === "ArrowDown") setSlashIndex((active + 1) % slash.length);
              else if (key === "ArrowUp") setSlashIndex((active - 1 + slash.length) % slash.length);
              else if (key === "Enter") applySlash(slash[active]!, index);
              else if (key === "Escape") setSlashDismissed(`${block.id}:${plainText(block.runs)}`);
              else return false;
              return true;
            },
            onEnter: (start, end) => applyStep(splitBlock(doc, block.id, start, end, newId), "Nouveau bloc."),
            onBackspaceAtStart: () => applyStep(backspaceAtStart(doc, block.id), "Blocs réunis."),
            onDeleteAtEnd: () => applyStep(deleteAtEnd(doc, block.id), "Blocs réunis."),
            onTab: (shift) => {
              const next = indentItem(doc, block.id, shift ? -1 : 1);
              if (!next) return false;
              manipulate(next, shift ? "Niveau remonté." : "Niveau descendu.");
              if (focus) setPending({ id: block.id, sel: { ...focus.sel } });
              return true;
            },
            onMark: (m) => act.mark(m),
            onUndo: (redo) => (!redo && lastWasManipulation.current ? undo() : false),
          }}
        />
        {slash && (
          <ul className="slash-menu" role="listbox" aria-label="Commandes">
            {slash.map((c, i) => (
              <li
                key={c.key}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applySlash(c, index);
                }}
              >
                <strong>{c.label}</strong> <span className="tiny muted">{c.hint}</span>
              </li>
            ))}
            <li className="tiny muted slash-help" aria-hidden="true">
              ↑ ↓ pour choisir · Entrée pour insérer · Échap pour continuer à écrire
            </li>
          </ul>
        )}
      </div>
    );
  };

  const renderOther = (block: Exclude<ComposeBlock, TextBlock>, index: number) => {
    if (block.type === "table")
      return (
        <div className="block-body" id={`bloc-${block.id}`} onFocus={() => setFocus(null)}>
          <TableEditor
            table={block}
            index={index}
            onType={(t) => onChange(replaceBlock(block.id, t))}
            onStructure={(t, message) => manipulate(replaceBlock(block.id, t), message)}
          />
        </div>
      );
    if (block.type === "image")
      return (
        <div id={`bloc-${block.id}`} className="block-image-wrap" onFocus={() => setFocus(null)}>
          <ImageBlockView
            block={block}
            index={index}
            src={images?.src(block.attachmentId) ?? ""}
            selected={selected === block.id}
            registerRef={(el) => {
              if (el) refs.current.set(block.id, el);
            }}
            onSelect={() => {
              setFocus(null);
              setSelected((s) => (s === block.id ? null : block.id));
            }}
            onType={(next) => onChange(replaceBlock(block.id, next))}
            onCommit={(next, message) => manipulate(replaceBlock(block.id, next), message)}
            onRemove={() => remove(block.id)}
          />
        </div>
      );
    if (block.type === "divider")
      return (
        <div className="block-body">
          <div
            ref={(el) => {
              if (el) refs.current.set(block.id, el);
            }}
            className="block-divider"
            role="group"
            tabIndex={0}
            aria-label={`${blockLabel(block, index)} (Suppr pour le retirer)`}
            onFocus={() => setFocus(null)}
            onKeyDown={(e) => {
              if (e.key === "Backspace" || e.key === "Delete") {
                e.preventDefault();
                remove(block.id);
              }
            }}
          >
            {/* Un séparateur focalisable devrait porter une valeur (ARIA) : le focus va au cadre, le trait reste un trait. */}
            <hr />
          </div>
        </div>
      );
    return (
      <div className="block-body">
        <div
          ref={(el) => {
            if (el) refs.current.set(block.id, el);
          }}
          className="block-button"
          tabIndex={0}
          role="button"
          aria-pressed={selected === block.id}
          aria-label={`Bouton « ${block.label} » vers ${block.href}`}
          onFocus={() => setFocus(null)}
          onClick={() => setSelected(block.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setSelected(block.id);
            }
          }}
        >
          <ButtonPreview button={block} />
        </div>
        {selected === block.id && (
          <div className="cluster block-tools" role="toolbar" aria-label={`Actions du bouton « ${block.label} »`}>
            <button type="button" className="btn small" onClick={() => setPanel({ mode: "edit", id: block.id })}>
              Modifier
            </button>
            <button type="button" className="btn small" onClick={() => window.open(block.href, "_blank", "noopener,noreferrer")}>
              Tester le lien
            </button>
            <button type="button" className="btn small" onClick={() => setSelected(duplicate(index))}>
              Dupliquer
            </button>
            <button type="button" className="btn small" disabled={index === 0} onClick={() => move(index, index - 1)}>
              Monter
            </button>
            <button type="button" className="btn small" disabled={index === doc.blocks.length - 1} onClick={() => move(index, index + 1)}>
              Descendre
            </button>
            <button type="button" className="btn small danger" onClick={() => remove(block.id)}>
              Supprimer
            </button>
          </div>
        )}
      </div>
    );
  };

  const bar = (
    <FormatBar
      state={formatState}
      act={act}
      onUndo={history.length > 0 ? undo : undefined}
      assistant={{ count: assistant.count, onOpen: assistant.openFromBar }}
    />
  );

  const submitButton = (button: ButtonDraft) => {
    if (!panel) return;
    if (panel.mode === "edit") {
      const old = doc.blocks.find((b) => b.id === panel.id)!;
      manipulate(replaceBlock(panel.id, { ...button, type: "button", id: old.id }), "Bouton modifié.");
      setSelected(panel.id);
    } else {
      const block: ComposeBlock = { id: newId(), type: "button", ...button };
      const blocks = [...doc.blocks];
      if (panel.replace) blocks.splice(panel.at, 1, block);
      else blocks.splice(panel.at, 0, block);
      manipulate({ ...doc, blocks }, "Bouton inséré.");
      setSelected(block.id);
    }
    setPanel(null);
  };

  return (
    <div className="block-editor" role="group" aria-label={label} {...assistant.composition}>
      {toolbarHost ? createPortal(bar, toolbarHost) : bar}
      {assistant.layer}
      {images && (
        <input
          ref={imageInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void insertImage(file);
          }}
        />
      )}
      {imageBusy && (
        <p className="tiny muted" role="status">
          Ajout de l&apos;image…
        </p>
      )}
      {imageError && (
        <p className="tiny link-error" role="alert">
          {imageError}
        </p>
      )}
      {link && (
        <LinkPanel
          initial={link}
          editing={link.editing}
          onCancel={() => {
            setLink(null);
            setPending({ id: link.id, sel: { start: link.start, end: link.end } });
          }}
          onRemove={() => {
            const block = doc.blocks.find((b) => b.id === link.id);
            if (block && isTextBlock(block))
              manipulate(
                replaceBlock(block.id, { ...block, runs: patchRange(block.runs, link.start, link.end, { href: undefined }) }),
                "Lien retiré.",
              );
            setPending({ id: link.id, sel: { start: link.start, end: link.end } });
            setLink(null);
          }}
          onSubmit={(text, href) => {
            const block = doc.blocks.find((b) => b.id === link.id);
            if (block && isTextBlock(block)) {
              // Le texte remplacé garde les styles de son premier caractère (gras, couleur…).
              const base = sliceRuns(block.runs, link.start, link.end)[0] ?? {};
              const { text: _t, href: _h, ...marks } = base as Run;
              const runs = replaceRange(block.runs, link.start, link.end, [{ ...marks, text, href }]);
              manipulate(replaceBlock(block.id, { ...block, runs }), link.editing ? "Lien modifié." : "Lien ajouté.");
              setPending({ id: link.id, sel: { start: link.start + text.length, end: link.start + text.length } });
            }
            setLink(null);
          }}
        />
      )}
      <p className="sr" aria-live="polite">
        {announce}
      </p>
      {doc.blocks.map((block, index) => (
        <div key={block.id}>
          {insertion(index)}
          <div
            className="block-row"
            data-type={block.type}
            data-selected={selected === block.id ? "yes" : undefined}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              edgeScroll(e);
              const rect = e.currentTarget.getBoundingClientRect();
              setDropAt(e.clientY < rect.top + rect.height / 2 ? index : index + 1);
            }}
            onDrop={(e) => {
              if (dragging === null) return;
              e.preventDefault();
              if (dropAt === null) return;
              const from = doc.blocks.findIndex((b) => b.id === dragging);
              move(from, dropAt > from ? dropAt - 1 : dropAt);
              setDragging(null);
              setDropAt(null);
            }}
          >
            <div className="block-gutter">
              <button
                id={`poignee-${block.id}`}
                type="button"
                className="block-handle"
                draggable
                aria-expanded={menuFor === block.id}
                aria-label={`Déplacer le bloc ${index + 1} (flèches haut et bas, ou toucher pour le menu)`}
                onClick={() => setMenuFor((m) => (m === block.id ? null : block.id))}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("application/x-sylas-block", block.id);
                  setDragging(block.id);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setDropAt(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    move(index, index + (e.key === "ArrowUp" ? -1 : 1));
                  } else if (e.key === "Escape") setMenuFor(null);
                }}
              >
                <span aria-hidden="true">⠿</span>
              </button>
              {block.type === "paragraph" && (
                <button
                  type="button"
                  className="block-plus"
                  aria-label={`Insérer un bouton après le paragraphe ${index + 1}`}
                  onClick={() => setPanel({ mode: "insert", at: index + 1, replace: false })}
                >
                  <span aria-hidden="true">+</span>
                </button>
              )}
            </div>
            {isTextBlock(block) ? renderText(block, index) : renderOther(block, index)}
          </div>
          {menuFor === block.id && (
            <div className="cluster block-menu" role="toolbar" aria-label={`Bloc ${index + 1}`}>
              <button type="button" className="btn small" disabled={index === 0} onClick={() => move(index, index - 1)}>
                Monter
              </button>
              <button type="button" className="btn small" disabled={index === doc.blocks.length - 1} onClick={() => move(index, index + 1)}>
                Descendre
              </button>
              <button type="button" className="btn small" onClick={() => duplicate(index)}>
                Dupliquer
              </button>
              <button type="button" className="btn small danger" onClick={() => remove(block.id)}>
                Supprimer
              </button>
            </div>
          )}
          {panel &&
            ((panel.mode === "edit" && panel.id === block.id) ||
              (panel.mode === "insert" && (panel.replace ? panel.at === index : panel.at === index + 1))) && (
              <ButtonPanel
                mode={panel.mode}
                initial={panel.mode === "edit" && block.type === "button" ? block : emptyButton()}
                onCancel={() => setPanel(null)}
                onSubmit={submitButton}
              />
            )}
        </div>
      ))}
      {insertion(doc.blocks.length)}
      {panel?.mode === "insert" && !panel.replace && panel.at === 0 && doc.blocks.length === 0 && (
        <ButtonPanel mode="insert" initial={emptyButton()} onCancel={() => setPanel(null)} onSubmit={submitButton} />
      )}
      <button
        type="button"
        className="btn small block-add-paragraph"
        onClick={() => {
          const block: TextBlock = { id: newId(), type: "paragraph", runs: [] };
          manipulate({ ...doc, blocks: [...doc.blocks, block] }, "Paragraphe ajouté.");
          setPending({ id: block.id, sel: { start: 0, end: 0 } });
        }}
      >
        Ajouter un paragraphe
      </button>
    </div>
  );
}
