"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { applySuggestion, ignoreKey, localSuggestions, type Suggestion } from "@/domains/writing/checks";
import { detectLanguage, LANGUAGE_LABEL, LANGUAGES, type Language } from "@/domains/writing/language";
import { AiTools, PlainEditable, SuggestionList } from "./writing-parts";

/**
 * Le panneau de l'assistant de rédaction (Communication V7, M10, points 1 à 7), commun à toutes les zones de
 * rédaction de SYLAS : panneau flottant blanc de 420 à 480 px près du passage (feuille au-dessus du clavier sur
 * téléphone), le passage éditable et souligné en haut, les outils et les suggestions en dessous.
 *
 * Échap ferme sans rien appliquer. Rien n'est envoyé : le panneau ne fait que proposer, et chaque remplacement
 * passe par le parent, qui l'inscrit dans son historique d'annulation.
 */

/** Le panneau suit son ancre, au-dessous si la place le permet, sinon au-dessus, sans couvrir le passage. */
function Floating({
  anchor,
  label,
  onClose,
  children,
}: {
  anchor: DOMRect | null;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // La position se pose directement sur l'élément, mesuré après son rendu, et suit sa taille (un accord ou une
  // proposition qui s'ajoute) : le panneau ne déborde jamais de l'écran, sans second rendu pour le placer.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const width = Math.min(480, Math.max(420, window.innerWidth - 32));
      if (window.innerWidth < 640 || !anchor) {
        el.removeAttribute("style");
        el.dataset.placed = "sheet";
        return;
      }
      const height = el.offsetHeight;
      const below = anchor.bottom + 8;
      const wanted = below + height <= window.innerHeight - 8 ? below : anchor.top - height - 8;
      const top = Math.max(8, Math.min(wanted, window.innerHeight - height - 8));
      const left = Math.min(Math.max(8, anchor.left), window.innerWidth - width - 8);
      Object.assign(el.style, { top: `${top}px`, left: `${left}px`, width: `${width}px` });
      el.dataset.placed = "anchored";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [anchor]);
  // Échap ferme sans rien appliquer, même quand le focus a quitté le panneau (un bouton qui disparaît après usage).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => previous?.focus?.();
  }, []);
  return (
    <div ref={ref} className="writing-panel" role="dialog" aria-label={label}>
      {children}
    </div>
  );
}

function LanguagePicker({
  value,
  detected,
  onChange,
}: {
  value: Language | null;
  detected: Language;
  onChange: (l: Language | null) => void;
}) {
  return (
    <select
      className="select small"
      aria-label="Langue de la rédaction"
      value={value ?? "auto"}
      onChange={(e) => onChange(e.target.value === "auto" ? null : (e.target.value as Language))}
    >
      <option value="auto">Automatique ({LANGUAGE_LABEL[detected]})</option>
      {LANGUAGES.map((l) => (
        <option key={l} value={l}>
          {LANGUAGE_LABEL[l]}
        </option>
      ))}
    </select>
  );
}

const header = (title: string, picker: ReactNode, onClose: () => void) => (
  <div className="writing-head">
    <strong>{title}</strong>
    <span className="cluster">
      {picker}
      <button type="button" className="btn small" data-autofocus onClick={onClose}>
        Fermer<span className="sr"> l&apos;assistant (Échap)</span>
      </button>
    </span>
  </div>
);

/** Le passage choisi : une copie éditable, tenue en phase avec le texte d'origine à chaque geste. */
export function SelectionPanel({
  anchor,
  text,
  sentence,
  language,
  onLanguage,
  today,
  consented,
  onConsent,
  onText,
  onClose,
}: {
  anchor: DOMRect | null;
  text: string;
  /** La phrase autour du passage : ce que reçoivent les synonymes, et rien de plus. */
  sentence: string;
  language: Language | null;
  onLanguage: (l: Language | null) => void;
  today: string;
  consented: boolean;
  onConsent: () => void;
  /** `record` : un geste à garder dans l'historique (suggestion acceptée, proposition remplacée), pas la frappe. */
  onText: (text: string, record: boolean) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [ignored, setIgnored] = useState<Set<string>>(() => new Set());
  const [focused, setFocused] = useState<Suggestion | null>(null);
  const detected = detectLanguage(text) ?? "fr";
  const lang = language ?? detected;
  const suggestions = useMemo(
    () => localSuggestions(text, lang, today).filter((s) => !ignored.has(ignoreKey(text, s))),
    [text, lang, today, ignored],
  );
  const word = /^[\p{L}'’-]+$/u.test(text.trim()) ? text.trim() : null;
  return (
    <Floating anchor={anchor} label="Assistant de rédaction" onClose={onClose}>
      {header("Assistant de rédaction", <LanguagePicker value={language} detected={detected} onChange={onLanguage} />, onClose)}
      <PlainEditable
        id={`${id}-passage`}
        value={text}
        onChange={(t) => onText(t, false)}
        marks={suggestions}
        focused={focused}
        label="Passage choisi (modifiable)"
      />
      <div className="writing-body">
        <AiTools
          text={text}
          language={lang}
          word={word}
          sentence={sentence}
          consented={consented}
          onConsent={onConsent}
          onReplace={(t) => onText(t, true)}
        />
        <SuggestionList
          items={suggestions}
          onFocus={setFocused}
          onAccept={(s) => onText(applySuggestion(text, s), true)}
          onIgnore={(s) => setIgnored((set) => new Set(set).add(ignoreKey(text, s)))}
          onAcceptAll={(list) =>
            onText(
              list.reduceRight((t, s) => applySuggestion(t, s), text),
              true,
            )
          }
        />
      </div>
    </Floating>
  );
}

/** `suggestion.id` doit être unique dans toute la rédaction (préfixé par le bloc). */
export type DocItem = { key: string; where: string; suggestion: Suggestion };

/** Toutes les suggestions d'une rédaction, bloc par bloc ; accepter ne remplace que le passage concerné. */
export function DocumentPanel({
  anchor,
  items,
  language,
  detected,
  onLanguage,
  live,
  onLive,
  hideLive = false,
  onAccept,
  onIgnore,
  onAcceptAll,
  onFocus,
  onClose,
}: {
  anchor: DOMRect | null;
  items: DocItem[];
  language: Language | null;
  detected: Language;
  onLanguage: (l: Language | null) => void;
  live: boolean;
  onLive: (on: boolean) => void;
  /** Un champ de texte simple ne souligne rien : pas de réglage « pendant la frappe ». */
  hideLive?: boolean;
  onAccept: (item: DocItem) => void;
  onIgnore: (item: DocItem) => void;
  onAcceptAll: (items: DocItem[]) => void;
  onFocus: (item: DocItem | null) => void;
  onClose: () => void;
}) {
  const keyOf = (s: Suggestion) => items.find((i) => i.suggestion === s)!;
  return (
    <Floating anchor={anchor} label="Suggestions de l'assistant" onClose={onClose}>
      {header("Suggestions", <LanguagePicker value={language} detected={detected} onChange={onLanguage} />, onClose)}
      <div className={`writing-body${items.length === 0 ? " is-empty" : ""}`}>
        {!hideLive && (
          <label className="cluster tiny">
            <input type="checkbox" checked={live} onChange={(e) => onLive(e.target.checked)} /> Corriger pendant la frappe
          </label>
        )}
        <SuggestionList
          items={items.map((i) => i.suggestion)}
          where={(s) => keyOf(s).where}
          onFocus={(s) => onFocus(s ? keyOf(s) : null)}
          onAccept={(s) => onAccept(keyOf(s))}
          onIgnore={(s) => onIgnore(keyOf(s))}
          onAcceptAll={(list) => onAcceptAll(list.map(keyOf))}
        />
        <p className="tiny muted">
          Corrections calculées dans SYLAS, sans IA. Pour reformuler, traduire ou changer le ton, sélectionne un passage.
        </p>
      </div>
    </Floating>
  );
}
