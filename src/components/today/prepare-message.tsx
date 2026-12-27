"use client";

import Link from "@/components/link";
import { useState } from "react";
import { Dialog } from "../dialog";

/**
 * « Relancer » (plan unique 11) : prépare un message, ne l'envoie jamais. La
 * fenêtre montre un texte modifiable, le copie, et ouvre la source ; c'est
 * Alex qui l'envoie, par le canal de son choix.
 */
export function PrepareMessage({
  action,
  label,
  title,
  text,
  sourceHref,
  sourceLabel,
}: {
  /** Le libellé du bouton (« Relancer »). */
  action: string;
  /** Ce qu'on relance, pour le nom accessible du bouton. */
  label: string;
  title: string;
  text: string;
  sourceHref: string;
  sourceLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(text);
  const [copied, setCopied] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied("Texte copié. Rien n'est parti.");
    } catch {
      setCopied("Copie impossible ici : sélectionne le texte à la main.");
    }
  };
  return (
    <>
      <button
        type="button"
        className="btn small"
        aria-label={`${action} : ${label}`}
        onClick={() => {
          setDraft(text);
          setCopied("");
          setOpen(true);
        }}
      >
        {action}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        subtitle="Message préparé, jamais envoyé : copie-le là où tu écris."
        footer={
          <>
            <button type="button" className="btn primary small" onClick={() => void copy()}>
              Copier le texte
            </button>
            <Link className="btn small" href={sourceHref}>
              {sourceLabel}
            </Link>
          </>
        }
      >
        <label className="field">
          <span>Message</span>
          <textarea className="input" rows={7} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
        <p className="tiny" role="status">
          {copied}
        </p>
      </Dialog>
    </>
  );
}
