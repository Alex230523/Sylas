"use client";

import { useState } from "react";
import { Dialog } from "../../dialog";
import { renderHtml, renderText, type ComposeDoc, type SignatureText } from "@/domains/mail/compose-doc";

/**
 * Aperçu du mail tel qu'il sera sérialisé (Communication V7, 11.2 n° 15 et 16) : la version HTML dans un cadre isolé
 * (sans script ni origine), à la largeur d'un ordinateur, d'un téléphone (390 px) ou d'un petit écran (320 px), et la
 * version texte de la même révision. Un aperçu ne prouve pas le rendu exact chez le destinataire : l'écran le dit.
 */
const imageCount = (doc: ComposeDoc) => doc.blocks.filter((b) => b.type === "image").length;

const WIDTHS = { ordinateur: 680, telephone: 390, etroit: 320 } as const;
const LABELS = { ordinateur: "Ordinateur", telephone: "Téléphone (390 px)", etroit: "Petit écran (320 px)" } as const;

export function ComposePreview({
  open,
  onClose,
  doc,
  subject,
  from,
  to,
  quote = null,
  textOnly = false,
  startOnText = false,
  images = {},
  attachments = [],
  signature = null,
}: {
  open: boolean;
  onClose: () => void;
  doc: ComposeDoc;
  /** La citation protégée d'une réponse ou d'un transfert : elle part sous le texte, l'aperçu la montre. */
  quote?: string | null;
  /** Le compte n'envoie que du texte : l'aperçu montre ce qui partira vraiment (aperçu dégradé). */
  textOnly?: boolean;
  startOnText?: boolean;
  /** Les images du texte, en adresses `data:` (le cadre isolé ne lit rien d'autre). */
  images?: Record<string, string>;
  /** La signature de ce mail, avant la citation. */
  signature?: SignatureText | null;
  /** Les pièces jointes qui partiront avec le mail. */
  attachments?: { id: string; filename: string; size: number }[];
  subject: string;
  from: string;
  to: string;
}) {
  const [width, setWidth] = useState<keyof typeof WIDTHS>("ordinateur");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:16px">${renderHtml(doc, { quote, images, signature })}</body></html>`;
  return (
    <Dialog open={open} onClose={onClose} title="Aperçu du mail" subtitle={subject || "(sans objet)"}>
      <p className="tiny muted">
        De {from} · À {to || "(personne)"}. Un aperçu dans SYLAS ne prouve pas le rendu exact chez le destinataire.
      </p>
      {textOnly ? (
        <>
          <p className="composer-alert" role="note">
            Aperçu dégradé : ce compte n&apos;envoie que du texte. Voici exactement ce qui partira.
          </p>
          <pre className="compose-preview-text">{renderText(doc, { quote, signature })}</pre>
        </>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Largeur de l'aperçu">
            {(Object.keys(WIDTHS) as (keyof typeof WIDTHS)[]).map((w) => (
              <button key={w} type="button" role="tab" aria-selected={width === w} onClick={() => setWidth(w)}>
                {LABELS[w]}
              </button>
            ))}
          </div>
          <div className="compose-preview-frame" style={{ width: WIDTHS[width] }}>
            <iframe title={`Aperçu HTML — ${LABELS[width]}`} sandbox="" srcDoc={html} />
          </div>
          <details open={startOnText || undefined}>
            <summary>Version texte (clients sans HTML)</summary>
            <pre className="compose-preview-text">{renderText(doc, { quote, signature })}</pre>
          </details>
        </>
      )}
      {attachments.length > 0 && (
        <div className="compose-preview-attachments">
          <p className="tiny">
            {attachments.length === 1 ? "Pièce jointe" : `${attachments.length} pièces jointes`}
            {textOnly && imageCount(doc) > 0 ? " (et les images du texte)" : ""} :
          </p>
          <ul>
            {attachments.map((a) => (
              <li key={a.id} className="tiny">
                {a.filename} ·{" "}
                {a.size >= 1048576
                  ? `${(a.size / 1048576).toFixed(1).replace(".", ",")} Mo`
                  : `${Math.max(1, Math.round(a.size / 1024))} Ko`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
