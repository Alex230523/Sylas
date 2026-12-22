"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  BUTTON_DEFAULTS,
  buttonColors,
  checkHref,
  contrastRatio,
  isPrivateHref,
  readableText,
  type ButtonBlock,
} from "@/domains/mail/compose-doc";

/**
 * Le panneau d'édition d'un bouton (Communication V7, 11.1) : aperçu en direct en haut, champs dans l'ordre du cahier
 * (texte, destination, apparence, alignement, taille, largeur), Annuler / Insérer ou Enregistrer en bas. Le focus va
 * au libellé à l'ouverture, Échap annule sans rien modifier. La destination est vérifiée avant l'insertion.
 */
export type ButtonDraft = Omit<ButtonBlock, "id" | "type">;

export const emptyButton = (): ButtonDraft => ({ label: "", href: "", ...BUTTON_DEFAULTS });

export function ButtonPreview({ button }: { button: ButtonDraft }) {
  const { text, background } = buttonColors(button);
  return (
    <div className="mail-button-preview" style={{ textAlign: button.align }}>
      <span
        className="mail-button-sample"
        data-size={button.size}
        data-width={button.width}
        style={{ color: text, backgroundColor: background, borderColor: button.bg }}
      >
        {button.label.trim() || "Texte du bouton"}
      </span>
    </div>
  );
}

export function ButtonPanel({
  initial,
  mode,
  onCancel,
  onSubmit,
}: {
  initial: ButtonDraft;
  mode: "insert" | "edit";
  onCancel: () => void;
  onSubmit: (button: ButtonDraft) => void;
}) {
  const [b, setB] = useState<ButtonDraft>(initial);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const label = useRef<HTMLTextAreaElement>(null);
  const uid = useId();
  useEffect(() => label.current?.focus(), []);
  const set = (patch: Partial<ButtonDraft>) => {
    setB((prev) => ({ ...prev, ...patch }));
    setError("");
  };
  const href = checkHref(b.href);
  const colors = buttonColors(b);
  const lowContrast = contrastRatio(colors.text, colors.background) < 4.5;

  const submit = () => {
    if (!b.label.trim()) return setError("Écris le texte du bouton.");
    if (!href.ok) return setError(href.reason);
    onSubmit({ ...b, href: b.href.trim() });
  };

  return (
    <div
      className="button-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${uid}-titre`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <h3 id={`${uid}-titre`} className="lbl tiny">
        {mode === "insert" ? "Insérer un bouton" : "Modifier le bouton"}
      </h3>
      <ButtonPreview button={b} />
      <label className="field">
        <span>Texte du bouton</span>
        <textarea
          ref={label}
          className="input"
          rows={1}
          maxLength={120}
          value={b.label}
          onChange={(e) => set({ label: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Confirmer ma présence"
        />
      </label>
      <label className="field">
        <span>Destination (adresse https://)</span>
        <input
          className="input"
          type="url"
          inputMode="url"
          value={b.href}
          onChange={(e) => set({ href: e.target.value })}
          placeholder="https://"
          aria-describedby={`${uid}-domaine`}
        />
      </label>
      <p id={`${uid}-domaine`} className="tiny" role="status">
        {b.href.trim() ? (
          href.ok ? (
            <>
              Mène vers <strong>{href.domain}</strong>
            </>
          ) : (
            href.reason
          )
        ) : (
          "Le lien ne s'ouvre jamais tout seul."
        )}
        {href.ok && isPrivateHref(b.href) && " — lien interne : un destinataire externe ne pourra sans doute pas l'ouvrir."}
      </p>
      {href.ok && (
        <div className="cluster">
          <button
            type="button"
            className="btn small"
            onClick={() => {
              void navigator.clipboard?.writeText(b.href.trim()).then(() => setCopied(true));
            }}
          >
            {copied ? "Copié" : "Copier le lien"}
          </button>
          <button type="button" className="btn small" onClick={() => window.open(b.href.trim(), "_blank", "noopener,noreferrer")}>
            Tester le lien
          </button>
        </div>
      )}
      <fieldset className="button-panel-choice">
        <legend>Apparence</legend>
        {(
          [
            ["solid", "Plein"],
            ["outline", "Contour"],
          ] as const
        ).map(([value, text]) => (
          <label key={value}>
            <input type="radio" name={`${uid}-fill`} checked={b.fill === value} onChange={() => set({ fill: value })} />
            {text}
          </label>
        ))}
      </fieldset>
      <div className="cluster">
        <label className="field button-panel-color">
          <span>{b.fill === "outline" ? "Couleur" : "Fond"}</span>
          <input type="color" value={b.bg} onChange={(e) => set({ bg: e.target.value })} />
        </label>
        {b.fill === "solid" && (
          <label className="field button-panel-color">
            <span>Texte</span>
            <input type="color" value={b.fg} onChange={(e) => set({ fg: e.target.value })} />
          </label>
        )}
      </div>
      {lowContrast && (
        <p className="tiny" role="status">
          Texte peu lisible sur cette couleur.{" "}
          <button
            type="button"
            className="btn small"
            onClick={() => (b.fill === "solid" ? set({ fg: readableText(b.bg) }) : set({ bg: "#1d4ed8" }))}
          >
            Utiliser une variante lisible
          </button>
        </p>
      )}
      {(
        [
          [
            "align",
            "Alignement",
            [
              ["left", "Gauche"],
              ["center", "Centre"],
              ["right", "Droite"],
            ],
          ],
          [
            "size",
            "Taille",
            [
              ["compact", "Compacte"],
              ["normal", "Normale"],
              ["large", "Large"],
            ],
          ],
          [
            "width",
            "Largeur",
            [
              ["auto", "Ajustée au texte"],
              ["full", "Pleine largeur"],
            ],
          ],
        ] as const
      ).map(([key, legend, options]) => (
        <fieldset key={key} className="button-panel-choice">
          <legend>{legend}</legend>
          {options.map(([value, text]) => (
            <label key={value}>
              <input
                type="radio"
                name={`${uid}-${key}`}
                checked={b[key] === value}
                onChange={() => set({ [key]: value } as Partial<ButtonDraft>)}
              />
              {text}
            </label>
          ))}
        </fieldset>
      ))}
      {error && (
        <p className="tiny danger" role="alert">
          {error}
        </p>
      )}
      <div className="cluster button-panel-actions">
        <button type="button" className="btn small" onClick={onCancel}>
          Annuler
        </button>
        <button type="button" className="btn small primary" onClick={submit}>
          {mode === "insert" ? "Insérer" : "Enregistrer"}
        </button>
      </div>
    </div>
  );
}
