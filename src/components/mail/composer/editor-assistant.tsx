"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { isTextBlock, plainText, rewriteRange, sliceRuns, type ComposeBlock, type ComposeDoc } from "@/domains/mail/compose-doc";
import { ignoreKey, localSuggestions, type Suggestion } from "@/domains/writing/checks";
import { detectLanguage, type Language } from "@/domains/writing/language";
import { localDate } from "@/lib/time";
import { clearHighlights, setHighlight, type HighlightName } from "@/components/writing/highlights";
import { DocumentPanel, SelectionPanel, type DocItem } from "@/components/writing/writing-panel";
import { rangeAtOffsets } from "./rich-text";

/**
 * L'assistant de rédaction branché sur l'éditeur des mails (Communication V7, M10 ; 11.2 capacité 17).
 *
 * - Pendant la frappe (désactivable) : après une courte pause, les blocs modifiés sont relus sur place, sans IA ;
 *   les fautes sont soulignées sans toucher au texte, et le compteur de la barre ouvre la liste des suggestions.
 *   Rien n'est relu pendant une composition au clavier (accents, idéogrammes).
 * - Sur une sélection : un bouton discret près du passage, ou « Assistant » dans la barre, ouvre le panneau ;
 *   le passage reste surligné en lilas. Chaque remplacement garde styles, liens et blocs (`rewriteRange`) et
 *   entre dans « Annuler la dernière action ».
 *
 * Ni les citations, ni les tableaux, ni les boutons, ni la signature ne passent par l'assistant.
 */
type Sel = { start: number; end: number };
type Open =
  | { mode: "selection"; blockId: string; start: number; length: number; anchor: DOMRect | null }
  | { mode: "document"; anchor: DOMRect | null };

const LIVE_KEY = "sylas.redaction.correction-continue";
const PAUSE_MS = 600;
/** Les blocs où l'assistant intervient : le texte écrit par Alex, pas les citations. */
const assisted = (b: ComposeBlock) => isTextBlock(b) && b.type !== "quote";

// Une relecture ne dépend que du texte du bloc, de la langue et du jour : seuls les blocs modifiés sont relus.
const cache = new Map<string, Suggestion[]>();
function checksOf(text: string, lang: Language, today: string): Suggestion[] {
  const key = `${today}|${lang}|${text}`;
  let list = cache.get(key);
  if (!list) {
    list = localSuggestions(text, lang, today);
    cache.set(key, list);
    if (cache.size > 300) cache.delete(cache.keys().next().value!);
  }
  return list;
}

function readLive(): boolean {
  try {
    return typeof window === "undefined" || window.localStorage.getItem(LIVE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function useEditorAssistant({
  doc,
  focus,
  refs,
  manipulate,
  onChange,
  restore,
}: {
  doc: ComposeDoc;
  focus: { id: string; sel: Sel } | null;
  refs: RefObject<Map<string, HTMLElement>>;
  manipulate: (next: ComposeDoc, message: string) => void;
  onChange: (next: ComposeDoc) => void;
  /** Remet le curseur dans le texte à la fermeture du panneau. */
  restore: (id: string, sel: Sel) => void;
}) {
  const owner = useId();
  const [live, setLive] = useState(readLive);
  const [language, setLanguage] = useState<Language | null>(null);
  const [consented, setConsented] = useState(false);
  const [ignored, setIgnored] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState<Open | null>(null);
  const [focusItem, setFocusItem] = useState<DocItem | null>(null);
  const [checked, setChecked] = useState<ComposeDoc>(doc);
  const composing = useRef(false);
  const today = localDate();

  // Relire après une pause, jamais à chaque touche ni pendant une composition.
  useEffect(() => {
    if (!live && open?.mode !== "document") return;
    const timer = setTimeout(() => {
      if (!composing.current) setChecked(doc);
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [doc, live, open?.mode]);

  const allText = doc.blocks.map((b) => (isTextBlock(b) ? plainText(b.runs) : "")).join("\n");
  const detected = detectLanguage(allText) ?? "fr";
  const lang = language ?? detected;

  const items = useMemo<DocItem[]>(() => {
    if (!live && open?.mode !== "document") return [];
    const out: DocItem[] = [];
    checked.blocks.forEach((b, index) => {
      if (!assisted(b) || !isTextBlock(b)) return;
      const text = plainText(b.runs);
      const list = checksOf(text, lang, today);
      for (const s of list)
        if (!ignored.has(ignoreKey(text, s)))
          out.push({ key: b.id, where: `bloc ${index + 1}`, suggestion: { ...s, id: `${b.id}:${s.id}` } });
    });
    return out;
  }, [checked, lang, today, ignored, live, open?.mode]);

  // Les soulignements suivent le texte relu ; un bloc modifié depuis attend la prochaine relecture.
  useLayoutEffect(() => {
    const byCategory = new Map<HighlightName, Range[]>();
    const textNow = new Map(doc.blocks.filter(isTextBlock).map((b) => [b.id, plainText(b.runs)]));
    const textChecked = new Map(checked.blocks.filter(isTextBlock).map((b) => [b.id, plainText(b.runs)]));
    for (const item of live ? items : []) {
      const el = refs.current.get(item.key);
      if (!el || textNow.get(item.key) !== textChecked.get(item.key)) continue;
      const list = byCategory.get(item.suggestion.category) ?? [];
      list.push(rangeAtOffsets(el, item.suggestion.start, item.suggestion.end));
      byCategory.set(item.suggestion.category, list);
    }
    for (const name of ["spelling", "grammar", "style", "clarity", "optional"] as const)
      setHighlight(owner, name, byCategory.get(name) ?? []);
    const target =
      open?.mode === "selection" && refs.current.get(open.blockId)
        ? [rangeAtOffsets(refs.current.get(open.blockId)!, open.start, open.start + open.length)]
        : [];
    setHighlight(owner, "target", target);
    const fEl = focusItem && refs.current.get(focusItem.key);
    setHighlight(owner, "focus", fEl ? [rangeAtOffsets(fEl, focusItem.suggestion.start, focusItem.suggestion.end)] : []);
  });
  useEffect(() => () => clearHighlights(owner), [owner]);

  const block = (id: string) => doc.blocks.find((b) => b.id === id);

  const openSelection = () => {
    if (!focus || focus.sel.start === focus.sel.end) return false;
    const b = block(focus.id);
    if (!b || !assisted(b)) return false;
    const sel = window.getSelection();
    const anchor = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
    setOpen({ mode: "selection", blockId: b.id, start: focus.sel.start, length: focus.sel.end - focus.sel.start, anchor });
    return true;
  };

  const close = () => {
    if (open?.mode === "selection") restore(open.blockId, { start: open.start, end: open.start + open.length });
    setOpen(null);
    setFocusItem(null);
  };

  const applyIn = (b: ComposeBlock, list: Suggestion[]) => {
    if (!isTextBlock(b)) return b;
    let runs = b.runs;
    for (const s of [...list].sort((x, y) => y.start - x.start)) {
      if (s.replacement === null || plainText(runs).slice(s.start, s.end) !== s.original) continue;
      runs = rewriteRange(runs, s.start, s.end, s.replacement);
    }
    return { ...b, runs };
  };

  let panel = null;
  if (open?.mode === "selection") {
    const b = block(open.blockId);
    if (b && isTextBlock(b)) {
      const full = plainText(b.runs);
      const text = plainText(sliceRuns(b.runs, open.start, open.start + open.length));
      const from = Math.max(0, full.lastIndexOf(".", open.start - 1) + 1);
      const to = full.indexOf(".", open.start + open.length);
      panel = (
        <SelectionPanel
          anchor={open.anchor}
          text={text}
          sentence={full.slice(from, to < 0 ? undefined : to + 1).trim()}
          language={language}
          onLanguage={setLanguage}
          today={today}
          consented={consented}
          onConsent={() => setConsented(true)}
          onText={(next, record) => {
            const runs = rewriteRange(b.runs, open.start, open.start + open.length, next);
            const nextDoc = { ...doc, blocks: doc.blocks.map((x) => (x.id === b.id ? { ...b, runs } : x)) };
            if (record) manipulate(nextDoc, "Passage remplacé.");
            else onChange(nextDoc);
            setOpen({ ...open, length: next.length });
          }}
          onClose={close}
        />
      );
    }
  } else if (open?.mode === "document") {
    panel = (
      <DocumentPanel
        anchor={open.anchor}
        items={items}
        language={language}
        detected={detected}
        onLanguage={setLanguage}
        live={live}
        onLive={(on) => {
          setLive(on);
          try {
            window.localStorage.setItem(LIVE_KEY, on ? "on" : "off");
          } catch {
            // Stockage du navigateur indisponible : le réglage vaut pour cette fenêtre seulement.
          }
        }}
        onFocus={setFocusItem}
        onAccept={(item) => {
          const b = block(item.key);
          if (b)
            manipulate(
              { ...doc, blocks: doc.blocks.map((x) => (x.id === b.id ? applyIn(b, [item.suggestion]) : x)) },
              "Correction appliquée.",
            );
        }}
        onIgnore={(item) => {
          const b = block(item.key);
          if (b && isTextBlock(b)) setIgnored((set) => new Set(set).add(ignoreKey(plainText(b.runs), item.suggestion)));
        }}
        onAcceptAll={(list) => {
          const byBlock = new Map<string, Suggestion[]>();
          for (const i of list) byBlock.set(i.key, [...(byBlock.get(i.key) ?? []), i.suggestion]);
          // Une seule entrée d'historique : « Annuler la dernière action » défait toutes les corrections d'un coup.
          manipulate(
            { ...doc, blocks: doc.blocks.map((x) => (byBlock.has(x.id) ? applyIn(x, byBlock.get(x.id)!) : x)) },
            `${list.length} corrections appliquées.`,
          );
        }}
        onClose={close}
      />
    );
  }

  const selectionReady = Boolean(focus && focus.sel.start !== focus.sel.end && block(focus.id) && assisted(block(focus.id)!) && !open);
  let trigger = null;
  if (selectionReady && typeof window !== "undefined") {
    const sel = window.getSelection();
    const rect = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
    if (rect && rect.width > 0)
      trigger = (
        <button
          type="button"
          className="writing-trigger"
          style={{ top: Math.max(8, rect.top - 40), left: Math.min(rect.right + 4, window.innerWidth - 120) }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={openSelection}
        >
          Assistant<span className="sr"> de rédaction pour la sélection</span>
        </button>
      );
  }

  return {
    count: live ? items.length : null,
    /** Le bouton de la barre : la sélection s'il y en a une, sinon toutes les suggestions. */
    openFromBar: (anchor: DOMRect | null) => {
      if (!openSelection()) setOpen({ mode: "document", anchor });
    },
    composition: {
      onCompositionStart: () => {
        composing.current = true;
      },
      onCompositionEnd: () => {
        composing.current = false;
        setChecked(doc);
      },
    },
    layer:
      typeof document === "undefined"
        ? null
        : createPortal(
            <>
              {trigger}
              {panel}
            </>,
            document.body,
          ),
  };
}
