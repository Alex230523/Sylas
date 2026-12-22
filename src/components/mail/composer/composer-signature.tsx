"use client";

import { useEffect, useRef, useState } from "react";
import type { SignatureChoice } from "@/domains/mail/signatures";
import { api } from "../../use-api";

/**
 * La signature d'un mail dans la fenêtre de rédaction (Communication V7, 11.3) : SYLAS la propose selon le compte, le
 * projet, la place dans le fil et les destinataires, tant qu'Alex n'en a pas choisi une ; il peut la changer ou la
 * retoucher pour ce mail. Une signature retouchée n'est jamais remplacée sans son accord. Une seule signature, avant
 * la citation.
 */
export type SignatureState = {
  choice: "auto" | "full" | "short" | "none";
  signatureId: string | null;
  body: string | null;
  edited: boolean;
  reason: string | null;
};
export type SignatureOption = { id: string; contextId: string | null; kind: "full" | "short"; body: string };
export type Suggestion = { choice: SignatureChoice; options: SignatureOption[] };

/** Une signature encore automatique et non retouchée suit la proposition ; sinon rien ne change. */
export function applySuggestion(state: SignatureState, s: Suggestion): SignatureState {
  if (state.choice !== "auto" || state.edited) return state;
  if (state.signatureId === s.choice.signatureId && state.body === s.choice.body && state.reason === s.choice.reason) return state;
  return { choice: "auto", signatureId: s.choice.signatureId, body: s.choice.body, edited: false, reason: s.choice.reason };
}

const KIND = { full: "Complète", short: "Courte" } as const;

export function useSignatureSuggestion(
  query: {
    connectorId: string;
    contextId: string | null;
    addresses: string[];
    draftId: string | null;
  },
  /** Appelé à chaque proposition reçue : la fenêtre l'applique si la signature est encore automatique. */
  onSuggestion: (s: Suggestion) => void,
): Suggestion | null {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const callback = useRef(onSuggestion);
  useEffect(() => {
    callback.current = onSuggestion;
  });
  const key = `${query.connectorId}|${query.contextId ?? ""}|${query.addresses.join(",")}|${query.draftId ?? ""}`;
  useEffect(() => {
    const params = new URLSearchParams({ compte: query.connectorId });
    if (query.contextId) params.set("projet", query.contextId);
    if (query.draftId) params.set("brouillon", query.draftId);
    for (const a of query.addresses.slice(0, 50)) params.append("a", a);
    let alive = true;
    const timer = window.setTimeout(() => {
      api<Suggestion>(`/api/mails/redaction/signature?${params}`)
        .then((s) => {
          if (!alive) return;
          setSuggestion(s);
          callback.current(s);
        })
        .catch(() => {});
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la clé résume la demande
  }, [key]);
  return suggestion;
}

/** Le libellé d'une signature disponible : son genre, et le projet s'il en a un. */
export const optionLabel = (o: SignatureOption, projects: { id: string; label: string }[]) =>
  `${KIND[o.kind]} — ${o.contextId ? (projects.find((p) => p.id === o.contextId)?.label ?? "projet") : "compte"}`;

/** Le sélecteur « Signature » du pied de la fenêtre : compte, version choisie, motif consultable. */
export function SignatureSelect({
  accountLabel,
  state,
  suggestion,
  projects,
  onChange,
}: {
  accountLabel: string;
  state: SignatureState;
  suggestion: Suggestion | null;
  projects: { id: string; label: string }[];
  onChange: (next: SignatureState) => void;
}) {
  const [pending, setPending] = useState<SignatureState | null>(null);
  const options = suggestion?.options ?? [];
  const value = state.choice === "auto" ? "auto" : state.choice === "none" ? "none" : (state.signatureId ?? "none");
  const autoKind = suggestion?.choice.kind;
  const pick = (next: SignatureState) => (state.edited ? setPending(next) : onChange(next));
  return (
    <div className="composer-signature">
      <label className="cluster">
        <span className="tiny">Signature ({accountLabel})</span>
        <select
          className="select"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "auto")
              pick({
                choice: "auto",
                signatureId: suggestion?.choice.signatureId ?? null,
                body: suggestion?.choice.body ?? null,
                edited: false,
                reason: suggestion?.choice.reason ?? null,
              });
            else if (v === "none") pick({ choice: "none", signatureId: null, body: null, edited: false, reason: "Choisie par toi." });
            else {
              const o = options.find((x) => x.id === v);
              if (o) pick({ choice: o.kind, signatureId: o.id, body: o.body, edited: false, reason: "Choisie par toi." });
            }
          }}
        >
          <option value="auto">
            Automatique{autoKind && autoKind !== "none" ? ` (${KIND[autoKind].toLowerCase()})` : autoKind === "none" ? " (aucune)" : ""}
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {optionLabel(o, projects)}
            </option>
          ))}
          <option value="none">Aucune</option>
        </select>
      </label>
      {pending && (
        <div className="composer-alert" role="alert">
          <p>Ta signature retouchée pour ce mail sera remplacée.</p>
          <div className="cluster">
            <button
              type="button"
              className="btn small"
              onClick={() => {
                onChange(pending);
                setPending(null);
              }}
            >
              Remplacer ma retouche
            </button>
            <button type="button" className="btn small" onClick={() => setPending(null)}>
              Garder ma retouche
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** La signature dans le corps de la fenêtre : lue telle qu'elle partira, retouchable pour ce mail seulement. */
export function SignatureBlock({
  state,
  ambiguous,
  onChange,
}: {
  state: SignatureState;
  ambiguous: boolean;
  onChange: (next: SignatureState) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (state.choice === "none" || !state.body) {
    return state.reason && state.choice === "auto" ? <p className="tiny muted composer-signature-block">{state.reason}</p> : null;
  }
  return (
    <div className="composer-signature-block">
      {editing ? (
        <label className="field">
          <span className="tiny">Signature de ce mail (ta signature enregistrée ne change pas)</span>
          <textarea
            className="input textarea"
            rows={Math.min(8, state.body.split("\n").length + 1)}
            value={state.body}
            maxLength={2000}
            onChange={(e) => onChange({ ...state, body: e.target.value, edited: true })}
          />
        </label>
      ) : (
        <pre className="composer-signature-text">{`-- \n${state.body}`}</pre>
      )}
      <div className="cluster">
        <button type="button" className="btn small" onClick={() => setEditing((v) => !v)}>
          {editing ? "Terminer" : "Modifier pour ce mail"}
        </button>
        {state.edited && <span className="tiny muted">Retouchée pour ce mail</span>}
      </div>
      {state.reason && (
        <details className="tiny">
          <summary>Pourquoi cette signature ?</summary>
          <p>{state.reason}</p>
        </details>
      )}
      {ambiguous && (
        <p className="tiny composer-original-note" role="note">
          Destinataires mêlés : vérifie que cette signature convient à tous.
        </p>
      )}
    </div>
  );
}
