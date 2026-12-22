"use client";

import { useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ignoreKey, localSuggestions, type Suggestion } from "@/domains/writing/checks";
import { detectLanguage, type Language } from "@/domains/writing/language";
import { localDate } from "@/lib/time";
import { DocumentPanel, SelectionPanel, type DocItem } from "./writing-panel";

/**
 * L'assistant de rédaction (M10) pour un champ de texte simple (réponse dans Messages, puis les autres zones de
 * texte de SYLAS) : mêmes corrections locales, même panneau, mêmes outils d'IA après accord que dans les mails.
 *
 * Les remplacements passent par la saisie du navigateur (`insertText`) : ils entrent dans l'historique natif, et
 * Cmd+Z les défait comme une frappe ; « Tout corriger » remplace le texte d'un coup, donc se défait en une fois.
 * Un champ de texte ne sait pas souligner : les suggestions se lisent dans le panneau, avec leur compteur.
 */
type Open = { mode: "selection"; start: number; length: number; anchor: DOMRect | null } | { mode: "document"; anchor: DOMRect | null };

/** Remplace [start, end[ dans le champ comme le ferait une saisie, pour garder l'annulation native. */
function replaceIn(field: HTMLTextAreaElement, start: number, end: number, text: string, onFallback: (value: string) => void) {
  field.focus();
  field.setSelectionRange(start, end);
  // `execCommand` est ancien, mais c'est la seule voie qui garde Cmd+Z dans un <textarea> ; sans lui, on remplace.
  const done = typeof document.execCommand === "function" && document.execCommand("insertText", false, text);
  if (!done) onFallback(field.value.slice(0, start) + text + field.value.slice(end));
}

export function useTextAssistant({
  value,
  onChange,
  field,
}: {
  value: string;
  onChange: (value: string) => void;
  field: RefObject<HTMLTextAreaElement | null>;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const [language, setLanguage] = useState<Language | null>(null);
  const [consented, setConsented] = useState(false);
  const [ignored, setIgnored] = useState<Set<string>>(() => new Set());
  const today = localDate();
  const detected = detectLanguage(value) ?? "fr";
  const lang = language ?? detected;
  const suggestions = useMemo(
    () => localSuggestions(value, lang, today).filter((s) => !ignored.has(ignoreKey(value, s))),
    [value, lang, today, ignored],
  );
  const items: DocItem[] = suggestions.map((s) => ({ key: "texte", where: "message", suggestion: s }));

  const apply = (start: number, end: number, text: string) => {
    if (field.current) replaceIn(field.current, start, end, text, onChange);
    else onChange(value.slice(0, start) + text + value.slice(end));
  };

  const openFrom = (button: DOMRect | null) => {
    const el = field.current;
    if (el && el.selectionStart !== el.selectionEnd) {
      setOpen({
        mode: "selection",
        start: el.selectionStart,
        length: el.selectionEnd - el.selectionStart,
        anchor: el.getBoundingClientRect(),
      });
    } else setOpen({ mode: "document", anchor: button });
  };

  const close = () => {
    if (open?.mode === "selection" && field.current) {
      field.current.focus();
      field.current.setSelectionRange(open.start, open.start + open.length);
    }
    setOpen(null);
  };

  let panel = null;
  if (open?.mode === "selection") {
    const text = value.slice(open.start, open.start + open.length);
    const from = Math.max(0, value.lastIndexOf(".", open.start - 1) + 1);
    const to = value.indexOf(".", open.start + open.length);
    panel = (
      <SelectionPanel
        anchor={open.anchor}
        text={text}
        sentence={value.slice(from, to < 0 ? undefined : to + 1).trim()}
        language={language}
        onLanguage={setLanguage}
        today={today}
        consented={consented}
        onConsent={() => setConsented(true)}
        onText={(next, record) => {
          // La frappe dans le passage suit le champ sans passer par l'historique ; un remplacement, si.
          if (record) apply(open.start, open.start + open.length, next);
          else onChange(value.slice(0, open.start) + next + value.slice(open.start + open.length));
          setOpen({ ...open, length: next.length });
        }}
        onClose={close}
      />
    );
  } else if (open?.mode === "document") {
    panel = (
      <DocumentPanel
        anchor={open.anchor}
        items={items}
        language={language}
        detected={detected}
        onLanguage={setLanguage}
        live
        onLive={() => {}}
        hideLive
        onFocus={() => {}}
        onAccept={(item) => {
          const s = item.suggestion;
          if (s.replacement !== null && value.slice(s.start, s.end) === s.original) apply(s.start, s.end, s.replacement);
        }}
        onIgnore={(item) => setIgnored((set) => new Set(set).add(ignoreKey(value, item.suggestion)))}
        onAcceptAll={(list) => {
          let next = value;
          for (const s of [...list.map((i) => i.suggestion)].sort((a: Suggestion, b: Suggestion) => b.start - a.start))
            if (s.replacement !== null && next.slice(s.start, s.end) === s.original)
              next = next.slice(0, s.start) + s.replacement + next.slice(s.end);
          apply(0, value.length, next);
        }}
        onClose={close}
      />
    );
  }

  return {
    count: suggestions.length,
    open: openFrom,
    layer: typeof document === "undefined" || !panel ? null : createPortal(panel, document.body),
  };
}
