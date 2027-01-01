"use client";

import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { checkLinkHref, TEXT_COLORS, type Mark } from "@/domains/mail/compose-doc";
import { BLOCK_STYLES, type BlockStyle } from "@/domains/mail/compose-ops";

/**
 * La barre de mise en forme (11.2, capacités 1 à 6, 9 à 11) : gras, italique, souligné, barré, lien et style du bloc
 * toujours visibles ; taille, couleur, alignement et insertions derrière « Plus d'outils », pour garder la fenêtre
 * légère. Les boutons ne prennent pas le focus à la souris : la sélection reste dans le texte pendant qu'on clique.
 * Rien ne flotte au-dessus du texte sélectionné.
 */
export type FormatState = {
  /** Un bloc de texte a le curseur : sinon la barre est inactive. */
  enabled: boolean;
  marks: Record<Mark, boolean>;
  style: BlockStyle | null;
  align: "left" | "center" | "right" | null;
  inLink: boolean;
};

export type FormatActions = {
  mark: (m: Mark) => void;
  size: (s: "small" | "large" | undefined) => void;
  color: (c: string | undefined) => void;
  clearStyle: () => void;
  link: () => void;
  style: (s: BlockStyle) => void;
  align: (a: "left" | "center" | "right") => void;
  insert: (kind: "table" | "divider" | "callout" | "quote" | "image") => void;
};

const MARKS: { mark: Mark; label: string; short: string; keys?: string }[] = [
  { mark: "b", label: "Gras", short: "G", keys: "Ctrl+B" },
  { mark: "i", label: "Italique", short: "I", keys: "Ctrl+I" },
  { mark: "u", label: "Souligné", short: "S", keys: "Ctrl+U" },
  { mark: "s", label: "Barré", short: "B" },
];
const keepSelection = (e: MouseEvent) => e.preventDefault();

export type AssistantButton = { count: number | null; onOpen: (anchor: DOMRect | null) => void };

export function FormatBar({
  state,
  act,
  onUndo,
  assistant,
}: {
  state: FormatState;
  act: FormatActions;
  onUndo?: () => void;
  /** L'assistant de rédaction (M10) : la sélection s'il y en a une, sinon la liste des suggestions. */
  assistant?: AssistantButton;
}) {
  const [more, setMore] = useState(false);
  const off = !state.enabled;
  return (
    <div className="format-bar" role="toolbar" aria-label="Mise en forme">
      <div className="cluster format-row">
        {/* Un aria-label et non un <label> englobant : sinon le texte des options entre dans le nom du menu. */}
        <select
          className="select format-style"
          aria-label="Style du bloc"
          disabled={off || !state.style}
          value={state.style ?? "paragraph"}
          onChange={(e) => act.style(e.target.value as BlockStyle)}
        >
          {BLOCK_STYLES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        {MARKS.map((m) => (
          <button
            key={m.mark}
            type="button"
            className="format-btn"
            data-mark={m.mark}
            disabled={off}
            aria-pressed={state.marks[m.mark]}
            aria-label={m.keys ? `${m.label} (${m.keys})` : m.label}
            onMouseDown={keepSelection}
            onClick={() => act.mark(m.mark)}
          >
            <span aria-hidden="true">{m.short}</span>
          </button>
        ))}
        <button
          type="button"
          className="btn small"
          disabled={off}
          aria-pressed={state.inLink}
          onMouseDown={keepSelection}
          onClick={act.link}
        >
          {state.inLink ? "Modifier le lien" : "Lien"}
        </button>
        <button type="button" className="btn small" aria-expanded={more} onMouseDown={keepSelection} onClick={() => setMore((v) => !v)}>
          Plus d&apos;outils
        </button>
        {assistant && (
          <button
            type="button"
            className="btn small writing-open"
            onMouseDown={keepSelection}
            onClick={(e) => assistant.onOpen(e.currentTarget.getBoundingClientRect())}
          >
            Assistant
            {assistant.count ? " " : null}
            {assistant.count ? (
              <span className="writing-count">
                {assistant.count}
                <span className="sr"> suggestion{assistant.count > 1 ? "s" : ""}</span>
              </span>
            ) : null}
          </button>
        )}
        {/* Dans la barre (qui reste en haut en défilant) : jamais caché sous elle. */}
        {onUndo && (
          <button type="button" className="btn small" onMouseDown={keepSelection} onClick={onUndo}>
            Annuler la dernière action
          </button>
        )}
      </div>
      {more && (
        <div className="cluster format-row format-more">
          <span className="tiny muted">Taille</span>
          {(
            [
              ["small", "Petit"],
              [undefined, "Normal"],
              ["large", "Grand"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={label}
              type="button"
              className="btn small"
              disabled={off}
              onMouseDown={keepSelection}
              onClick={() => act.size(value)}
            >
              {label}
            </button>
          ))}
          <span className="tiny muted">Couleur</span>
          {TEXT_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              className="format-swatch"
              disabled={off}
              style={{ background: c.value }}
              aria-label={`Couleur ${c.label}`}
              onMouseDown={keepSelection}
              onClick={() => act.color(c.value)}
            />
          ))}
          <label className="format-custom-color">
            <span className="sr">Autre couleur</span>
            <input type="color" disabled={off} defaultValue="#111827" onChange={(e) => act.color(e.target.value.toLowerCase())} />
          </label>
          <button type="button" className="btn small" disabled={off} onMouseDown={keepSelection} onClick={act.clearStyle}>
            Style du paragraphe
          </button>
          <span className="tiny muted">Alignement</span>
          {(
            [
              ["left", "Aligner à gauche"],
              ["center", "Centrer"],
              ["right", "Aligner à droite"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="btn small"
              disabled={off || state.align === null}
              aria-pressed={state.align === value}
              onMouseDown={keepSelection}
              onClick={() => act.align(value)}
            >
              {label}
            </button>
          ))}
          <span className="tiny muted">Insérer</span>
          {(
            [
              ["table", "Tableau"],
              ["divider", "Séparateur"],
              ["callout", "Encadré"],
              ["quote", "Citation"],
              ["image", "Image"],
            ] as const
          ).map(([kind, label]) => (
            <button key={kind} type="button" className="btn small" onMouseDown={keepSelection} onClick={() => act.insert(kind)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Lien personnalisé (capacité 6) : le texte affiché et la destination sont deux champs distincts. */
export function LinkPanel({
  initial,
  editing,
  onCancel,
  onSubmit,
  onRemove,
}: {
  initial: { label: string; href: string };
  editing: boolean;
  onCancel: () => void;
  onSubmit: (label: string, href: string) => void;
  onRemove: () => void;
}) {
  const [label, setLabel] = useState(initial.label);
  const [href, setHref] = useState(initial.href);
  const [error, setError] = useState("");
  const first = useRef<HTMLInputElement>(null);
  const uid = useId();
  useEffect(() => first.current?.focus(), []);
  const check = href.trim() ? checkLinkHref(href) : null;
  return (
    <div
      className="link-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${uid}-t`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          // Dans une fenêtre (signature des Réglages), Échap ne ferme que ce panneau, pas la fenêtre et sa saisie.
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <h3 id={`${uid}-t`} className="tiny">
        {editing ? "Modifier le lien" : "Ajouter un lien"}
      </h3>
      <label className="field">
        <span>Texte du lien</span>
        <input ref={first} className="input" value={label} maxLength={500} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="field">
        <span>Adresse du lien</span>
        <input
          className="input"
          value={href}
          inputMode="url"
          placeholder="https://… ou mailto:…"
          onChange={(e) => {
            setHref(e.target.value);
            setError("");
          }}
        />
      </label>
      {check?.ok && (
        <p className="tiny" role="status">
          Ouvre {check.domain}
        </p>
      )}
      {error && (
        <p className="tiny link-error" role="alert">
          {error}
        </p>
      )}
      <div className="cluster">
        <button type="button" className="btn small" onClick={onCancel}>
          Annuler
        </button>
        {editing && (
          <button type="button" className="btn small" onClick={onRemove}>
            Retirer le lien
          </button>
        )}
        <button
          type="button"
          className="btn small primary"
          onClick={() => {
            if (!label.trim()) return setError("Écris le texte du lien.");
            const result = checkLinkHref(href);
            if (!result.ok) return setError(result.reason);
            onSubmit(label, href.trim());
          }}
        >
          {editing ? "Enregistrer" : "Ajouter le lien"}
        </button>
      </div>
    </div>
  );
}
