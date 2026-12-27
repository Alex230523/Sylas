"use client";

import Link from "@/components/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CATEGORY_LABEL, type Suggestion } from "@/domains/writing/checks";
import type { DiffPart } from "@/domains/writing/diff";
import { LANGUAGE_LABEL, LANGUAGES, type Language } from "@/domains/writing/language";
import { OP_LABEL, TONE_LABEL, TONES, type RewriteOp, type Tone } from "@/ai/prompts/writing";
import { api, ApiError } from "@/components/use-api";
import { getSelectionOffsets, rangeAtOffsets, setSelectionOffsets } from "@/components/mail/composer/rich-text";
import { clearHighlights, setHighlight, type HighlightName } from "./highlights";
import { useStyleOptions } from "./style-scope";

/**
 * Les pièces du panneau de l'assistant de rédaction (Communication V7, M10) : le passage éditable et souligné, la
 * liste des suggestions (original, remplacement, raison, Accepter / Ignorer) et les outils qui demandent une IA,
 * avec l'accord explicite avant que le passage parte.
 */

// ── Passage éditable, souligné sans toucher au DOM du texte ──────────────────────────────────────

export function PlainEditable({
  id,
  value,
  onChange,
  marks,
  focused,
  label,
}: {
  id: string;
  value: string;
  onChange: (text: string) => void;
  marks: Suggestion[];
  focused: Suggestion | null;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const owner = useId();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.innerText.replace(/\n$/, "") !== value) {
      const caret = document.activeElement === el ? getSelectionOffsets(el) : null;
      el.textContent = value;
      if (caret) setSelectionOffsets(el, Math.min(caret.start, value.length), Math.min(caret.end, value.length));
    }
    const by = (name: HighlightName) =>
      marks.filter((s) => s.category === name && s.end <= value.length).map((s) => rangeAtOffsets(el, s.start, s.end));
    for (const name of ["spelling", "grammar", "style", "clarity", "optional"] as const) setHighlight(owner, name, by(name));
    setHighlight(owner, "focus", focused && focused.end <= value.length ? [rangeAtOffsets(el, focused.start, focused.end)] : []);
  }, [value, marks, focused, owner]);
  useEffect(() => () => clearHighlights(owner), [owner]);
  return (
    <div
      ref={ref}
      id={id}
      className="writing-passage"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      tabIndex={0}
      aria-multiline="true"
      aria-label={label}
      spellCheck={false}
      onInput={(e) => onChange(e.currentTarget.innerText.replace(/\n$/, ""))}
    />
  );
}

// ── Suggestions ─────────────────────────────────────────────────────────────────────────────────

export function SuggestionList({
  items,
  onAccept,
  onIgnore,
  onFocus,
  onAcceptAll,
  where,
}: {
  items: Suggestion[];
  onAccept: (s: Suggestion) => void;
  onIgnore: (s: Suggestion) => void;
  onFocus: (s: Suggestion | null) => void;
  onAcceptAll: (list: Suggestion[]) => void;
  /** Où se trouve la suggestion, pour une liste qui couvre plusieurs blocs. */
  where?: (s: Suggestion) => string;
}) {
  const [preview, setPreview] = useState(false);
  const objective = items.filter((s) => s.objective && s.replacement !== null);
  if (items.length === 0)
    return (
      <p className="tiny muted writing-empty" role="status">
        Aucune suggestion : le texte reste modifiable.
      </p>
    );
  return (
    <div className="stack writing-suggestions">
      <p className="tiny" role="status">
        <strong>{items.length}</strong> suggestion{items.length > 1 ? "s" : ""}
      </p>
      {objective.length > 1 && (
        <div className="cluster">
          <button type="button" className="btn small" aria-expanded={preview} onClick={() => setPreview((v) => !v)}>
            Tout corriger ({objective.length})
          </button>
        </div>
      )}
      {preview && (
        <div className="writing-preview" role="group" aria-label="Corrections appliquées ensemble">
          <ul className="tiny">
            {objective.map((s) => (
              <li key={s.id}>
                {where ? `${where(s)} : ` : ""}« {show(s.original)} » → « {show(s.replacement!)} »
              </li>
            ))}
          </ul>
          <div className="cluster">
            <button
              type="button"
              className="btn small primary"
              onClick={() => {
                onAcceptAll(objective);
                setPreview(false);
              }}
            >
              Appliquer ces {objective.length} corrections
            </button>
            <button type="button" className="btn small" onClick={() => setPreview(false)}>
              Annuler
            </button>
          </div>
          <p className="tiny muted">Les changements de style, de ton ou de sens restent à décider un par un.</p>
        </div>
      )}
      <ul className="writing-list">
        {items.map((s) => (
          <li
            key={s.id}
            data-category={s.category}
            onMouseEnter={() => onFocus(s)}
            onMouseLeave={() => onFocus(null)}
            onFocus={() => onFocus(s)}
            onBlur={() => onFocus(null)}
          >
            <span className="writing-chip" data-category={s.category}>
              {CATEGORY_LABEL[s.category]}
            </span>
            {where && <span className="tiny muted"> · {where(s)}</span>}
            <p className="tiny">
              {s.replacement === null ? (
                <>« {show(s.original, 60)} »</>
              ) : (
                <>
                  <del>{show(s.original)}</del> → <ins>{show(s.replacement)}</ins>
                </>
              )}
              <br />
              <span className="muted">{s.reason}</span>
            </p>
            <div className="cluster">
              {s.replacement !== null && (
                <button type="button" className="btn small primary" onClick={() => onAccept(s)}>
                  Accepter<span className="sr"> : {show(s.replacement)}</span>
                </button>
              )}
              <button type="button" className="btn small" onClick={() => onIgnore(s)}>
                Ignorer<span className="sr"> : {show(s.original, 40)}</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Une espace, une espace insécable ou rien se lisent mal : on les nomme. */
function show(text: string, max = 40): string {
  if (text === "") return "(rien)";
  if (/^ +$/.test(text)) return text.length > 1 ? `${text.length} espaces` : "une espace";
  const t = text.replace(/\u00a0/g, "␣");
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

// ── Outils qui demandent une IA ─────────────────────────────────────────────────────────────────

type Status = {
  available: boolean;
  reason: "no_key" | "budget" | "policy" | null;
  message: string | null;
  destination: { provider: string; model: string; local: boolean } | null;
  maxCostEur: number;
};

type Request = { op: RewriteOp; tone?: Tone; target?: Language; styleId?: string } | { op: "synonyms" };
type Result = { text: string; note: string; warnings: string[]; diff: DiffPart[] };

const euro = (v: number) => `${v.toLocaleString("fr-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

export function AiTools({
  text,
  language,
  word,
  sentence,
  consented,
  onConsent,
  onReplace,
}: {
  text: string;
  language: Language;
  /** Un seul mot choisi : les synonymes passent en premier. */
  word: string | null;
  sentence: string;
  /** Alex a déjà accepté pour cette rédaction : on ne redemande pas. */
  consented: boolean;
  onConsent: () => void;
  onReplace: (text: string) => void;
}) {
  const [asked, setAsked] = useState<Request | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [synonyms, setSynonyms] = useState<string[] | null>(null);
  const [remember, setRemember] = useState(false);
  const [tone, setTone] = useState<Tone>("natural");
  const [target, setTarget] = useState<Language>(language === "en" ? "fr" : "en");
  const { styles, suggested } = useStyleOptions();
  const [pickedStyle, setPickedStyle] = useState<string | null>(null);
  // Le profil qui convient, celui qu'Alex choisit, ou le seul qui existe ; sinon il choisit d'abord.
  const style = styles.find((s) => s.id === (pickedStyle ?? suggested)) ?? (styles.length === 1 ? styles[0] : undefined);
  const sentFor = useRef<string | null>(null);
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  }, [text]);

  const ask = async (request: Request) => {
    setAsked(request);
    setResult(null);
    setSynonyms(null);
    setError("");
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Hors ligne : les corrections locales restent disponibles.");
      return;
    }
    const kind = request.op === "synonyms" ? "synonymes" : "redaction";
    try {
      const s = await api<Status>(
        `/api/redaction/assistant?kind=${kind}&chars=${Math.min(4000, (request.op === "synonyms" ? sentence : text).length)}`,
      );
      setStatus(s);
      if (s.available && consented) await run(request);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "L'assistant ne répond pas.");
    }
  };

  const run = async (request: Request) => {
    const passage = latest.current;
    sentFor.current = passage;
    setBusy(true);
    setError("");
    try {
      if (request.op === "synonyms") {
        const r = await api<{ synonyms: string[]; note: string }>("/api/redaction/assistant/synonymes", {
          body: { word: word ?? passage, sentence, consent: true },
        });
        if (sentFor.current === latest.current) setSynonyms(r.synonyms);
      } else {
        const r = await api<Result>("/api/redaction/assistant/reecrire", {
          body: {
            op: request.op,
            text: passage,
            language,
            tone: request.tone,
            target: request.target,
            styleId: request.styleId,
            consent: true,
          },
        });
        // Le passage a changé pendant le calcul : la proposition ne correspond plus à rien, on la jette.
        if (sentFor.current !== latest.current) setError("Le passage a changé pendant le calcul : relance si besoin.");
        else setResult(r);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "L'assistant ne répond pas : continue sans lui, ou réessaie.");
    } finally {
      setBusy(false);
    }
  };

  const tools: { op: RewriteOp; extra?: "tone" | "target" }[] = [
    { op: "correct" },
    { op: "rephrase" },
    { op: "shorten" },
    { op: "clarify" },
    { op: "tone", extra: "tone" },
    { op: "translate", extra: "target" },
    { op: "develop" },
    { op: "list" },
    { op: "paragraphs" },
  ];
  const needsConsent = asked && status?.available && !consented && !busy && !result && !synonyms;

  return (
    <div className="stack writing-ai">
      <div className="cluster writing-tools" role="group" aria-label="Retravailler avec l'IA">
        {word && (
          <button type="button" className="btn small" onClick={() => void ask({ op: "synonyms" })} disabled={busy}>
            Synonymes
          </button>
        )}
        {tools.map(({ op, extra }) =>
          extra === "tone" ? (
            <span key={op} className="cluster writing-tool-pair">
              <button type="button" className="btn small" disabled={busy} onClick={() => void ask({ op, tone })}>
                {OP_LABEL[op]}
              </button>
              <select className="select small" aria-label="Ton" value={tone} onChange={(e) => setTone(e.target.value as Tone)}>
                {TONES.map((t) => (
                  <option key={t} value={t}>
                    {TONE_LABEL[t]}
                  </option>
                ))}
              </select>
            </span>
          ) : extra === "target" ? (
            <span key={op} className="cluster writing-tool-pair">
              <button type="button" className="btn small" disabled={busy} onClick={() => void ask({ op, target })}>
                {OP_LABEL[op]}
              </button>
              <select
                className="select small"
                aria-label="Traduire en"
                value={target}
                onChange={(e) => setTarget(e.target.value as Language)}
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGE_LABEL[l]}
                  </option>
                ))}
              </select>
            </span>
          ) : (
            <button key={op} type="button" className="btn small" disabled={busy} onClick={() => void ask({ op })}>
              {OP_LABEL[op]}
            </button>
          ),
        )}
        {styles.length > 0 && (
          <span className="cluster writing-tool-pair">
            <button
              type="button"
              className="btn small"
              disabled={busy || !style}
              onClick={() => style && void ask({ op: "style", styleId: style.id })}
            >
              {OP_LABEL.style}
            </button>
            <select
              className="select small"
              aria-label="Profil de style"
              value={style?.id ?? ""}
              onChange={(e) => setPickedStyle(e.target.value)}
            >
              {!style && <option value="">Choisis un profil</option>}
              {styles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      {style && (
        <p className="tiny muted">
          Mon style : {style.summary}. <Link href="/reglages/mails#style">Changer</Link>
        </p>
      )}
      {asked && status && !status.available && (
        <p className="tiny link-error" role="alert">
          {status.message} La saisie et les corrections locales restent disponibles.
        </p>
      )}
      {needsConsent && status.destination && (
        <div className="writing-consent" role="group" aria-label="Accord avant l'envoi">
          <p className="tiny">
            Ce passage ({(asked.op === "synonyms" ? sentence : text).length} caractères) partira chez{" "}
            <strong>{status.destination.provider}</strong> ({status.destination.model})
            {status.destination.local ? ", sur ta machine, sans frais" : `, coût maximal ${euro(status.maxCostEur)}`}. Rien d&apos;autre de
            ta rédaction ne part, et rien ne sera remplacé sans ton clic.
          </p>
          <label className="cluster tiny">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Ne plus me demander pendant cette
            rédaction
          </label>
          <div className="cluster">
            <button
              type="button"
              className="btn small primary"
              onClick={() => {
                if (remember) onConsent();
                void run(asked);
              }}
            >
              Envoyer ce passage
            </button>
            <button type="button" className="btn small" onClick={() => setAsked(null)}>
              Annuler
            </button>
          </div>
        </div>
      )}
      {busy && (
        <p className="tiny muted" role="status">
          L&apos;IA travaille sur le passage…
        </p>
      )}
      {error && (
        <p className="tiny link-error" role="alert">
          {error}
        </p>
      )}
      {synonyms && (
        <div className="stack" role="group" aria-label="Synonymes">
          {synonyms.length === 0 ? (
            <p className="tiny muted">Aucun synonyme ne convient à cette phrase.</p>
          ) : (
            <ul className="cluster writing-synonyms">
              {synonyms.map((s) => (
                <li key={s}>
                  <button type="button" className="btn small" onClick={() => onReplace(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {result && asked && asked.op !== "synonyms" && (
        <div className="stack writing-result" role="group" aria-label={`Proposition : ${OP_LABEL[asked.op]}`}>
          <p className="writing-diff">
            {result.diff.map((d, i) =>
              d.kind === "same" ? (
                <span key={i}>{d.text}</span>
              ) : d.kind === "added" ? (
                <ins key={i}>
                  <span className="sr">[ajouté] </span>
                  {d.text}
                </ins>
              ) : (
                <del key={i}>
                  <span className="sr">[retiré] </span>
                  {d.text}
                </del>
              ),
            )}
          </p>
          {result.note && <p className="tiny muted">{result.note}</p>}
          {result.warnings.length > 0 && (
            <p className="tiny link-error" role="note">
              À vérifier : {result.warnings.join(" ; ")}.
            </p>
          )}
          <div className="cluster">
            <button
              type="button"
              className="btn small primary"
              onClick={() => {
                onReplace(result.text);
                setResult(null);
                setAsked(null);
              }}
            >
              Remplacer
            </button>
            <button type="button" className="btn small" onClick={() => void run(asked)}>
              Réessayer
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setResult(null);
                setAsked(null);
              }}
            >
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
