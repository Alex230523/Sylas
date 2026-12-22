"use client";

import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { normalizeRuns, plainText, runsHtml, type Run } from "@/domains/mail/compose-doc";
import { domToRuns, getSelectionOffsets, pastedRuns, setSelectionOffsets } from "./rich-text";

/**
 * Un bloc de texte enrichi (paragraphe, titre, élément de liste, citation, encadré) : un contenteditable dont le
 * contenu n'est jamais la source de vérité. À chaque frappe, on relit ses passages (`domToRuns`) ; le DOM n'est
 * réécrit que quand le document change par une autre voie (mise en forme, annulation), et la sélection est remise
 * aux mêmes positions de texte. Entrée, Retour arrière en début de bloc, Tab et les raccourcis de style sont
 * confiés à l'éditeur, qui seul connaît les blocs voisins.
 */
export type RichKeys = {
  onEnter: (start: number, end: number) => void;
  onBackspaceAtStart: () => void;
  onDeleteAtEnd: () => void;
  /** Vrai si l'éditeur a utilisé la touche (indentation d'une liste) ; sinon Tab quitte le bloc. */
  onTab: (shift: boolean) => boolean;
  onMark: (mark: "b" | "i" | "u") => void;
  onUndo: (redo: boolean) => boolean;
  /** Le menu des commandes / est ouvert : flèches, Entrée et Échap lui reviennent. */
  slashKey: (key: string) => boolean;
};

const html = (runs: Run[]) => runsHtml(runs) + (plainText(runs).endsWith("\n") ? "<br>" : "");

export function RichBlock({
  id,
  runs,
  label,
  placeholder,
  className,
  selection,
  onRuns,
  onSelect,
  onPasteRuns,
  keys,
  registerRef,
}: {
  id: string;
  runs: Run[];
  label: string;
  placeholder?: string;
  className: string;
  /** Une sélection à rétablir après le prochain rendu (mise en forme, focus d'un bloc créé). */
  selection: { start: number; end: number } | null;
  onRuns: (runs: Run[]) => void;
  onSelect: (start: number, end: number) => void;
  onPasteRuns: (runs: Run[], start: number, end: number) => void;
  keys: RichKeys;
  registerRef: (el: HTMLDivElement | null) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const shown = useRef<string>("");
  const applied = useRef<{ start: number; end: number } | null>(null);

  // Le DOM ne suit le document que si celui-ci a changé autrement que par la frappe dans ce bloc.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = JSON.stringify(normalizeRuns(domToRuns(el)));
    const wanted = JSON.stringify(normalizeRuns(runs));
    if (current !== wanted || shown.current === "") {
      el.innerHTML = html(runs);
      shown.current = wanted || "[]";
    }
    // Une sélection demandée ne s'applique qu'une fois : la frappe suivante ne doit pas ramener le curseur.
    if (selection && selection !== applied.current) {
      applied.current = selection;
      el.focus();
      setSelectionOffsets(el, selection.start, selection.end);
    }
  }, [runs, selection]);

  const offsets = () => (ref.current ? getSelectionOffsets(ref.current) : null);
  const keyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (keys.slashKey(e.key)) {
      e.preventDefault();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    const o = offsets();
    const length = plainText(runs).length;
    if (mod && !e.altKey && ["b", "i", "u"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      keys.onMark(e.key.toLowerCase() as "b" | "i" | "u");
      return;
    }
    if (mod && e.key.toLowerCase() === "z") {
      if (keys.onUndo(e.shiftKey)) e.preventDefault();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && o) {
      e.preventDefault();
      keys.onEnter(o.start, o.end);
      return;
    }
    if (e.key === "Backspace" && o && o.start === 0 && o.end === 0) {
      e.preventDefault();
      keys.onBackspaceAtStart();
      return;
    }
    if (e.key === "Delete" && o && o.start === length && o.end === length) {
      e.preventDefault();
      keys.onDeleteAtEnd();
      return;
    }
    if (e.key === "Tab" && keys.onTab(e.shiftKey)) e.preventDefault();
  };

  return (
    <div
      ref={(el) => {
        ref.current = el;
        registerRef(el);
      }}
      id={`bloc-${id}`}
      className={`rich-block ${className}`}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      data-placeholder={placeholder}
      spellCheck
      onInput={(e) => {
        const next = normalizeRuns(domToRuns(e.currentTarget));
        shown.current = JSON.stringify(next);
        onRuns(next);
      }}
      onKeyDown={keyDown}
      onKeyUp={() => {
        const o = offsets();
        if (o) onSelect(o.start, o.end);
      }}
      onMouseUp={() => {
        const o = offsets();
        if (o) onSelect(o.start, o.end);
      }}
      onFocus={() => {
        const o = offsets();
        onSelect(o?.start ?? 0, o?.end ?? 0);
      }}
      onPaste={(e) => {
        e.preventDefault();
        const o = offsets() ?? { start: plainText(runs).length, end: plainText(runs).length };
        onPasteRuns(pastedRuns(e.clipboardData), o.start, o.end);
      }}
      onDrop={(e) => {
        // Un glisser de texte depuis ailleurs passe par le même nettoyage que le collage.
        if (!e.dataTransfer.types.includes("text/html") && !e.dataTransfer.types.includes("text/plain")) return;
        if (e.dataTransfer.types.includes("application/x-sylas-block")) return;
        e.preventDefault();
        const o = offsets() ?? { start: plainText(runs).length, end: plainText(runs).length };
        onPasteRuns(pastedRuns(e.dataTransfer), o.start, o.end);
      }}
    />
  );
}
