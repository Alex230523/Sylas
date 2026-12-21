"use client";

import { useState } from "react";
import { Dialog } from "../dialog";
import { InteractionForm } from "./person-actions";

/**
 * « Appeler » ouvre « Appels avec [nom] » (V7 C5) plutôt que de composer aussitôt : SYLAS ne relève aucun journal
 * d'appels, la fenêtre le dit et montre seulement les appels notés à la main, puis propose d'appeler, de copier
 * le numéro ou de noter l'appel qui vient d'avoir lieu.
 */
export function PhoneButton({
  personId,
  name,
  phone,
  calls,
}: {
  personId: string;
  name: string;
  phone: string;
  calls: { id: string; at: string; note: string | null }[];
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState("");
  const day = new Intl.DateTimeFormat("fr-BE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Brussels" });
  return (
    <>
      <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Appeler
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Appels avec ${name}`} subtitle={phone}>
        <div className="stack">
          <div className="cluster">
            <a className="btn primary" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>
              Appeler le {phone}
            </a>
            <button
              type="button"
              className="btn"
              onClick={() =>
                navigator.clipboard
                  .writeText(phone)
                  .then(() => setCopied("Numéro copié."))
                  .catch(() => setCopied("Copie refusée par le navigateur."))
              }
            >
              Copier le numéro
            </button>
            <span role="status" className="tiny soft">
              {copied}
            </span>
          </div>
          <p className="tiny soft">
            Le journal d&apos;appels du téléphone n&apos;est pas relevé : seuls les appels notés ici apparaissent.
          </p>
          {calls.length === 0 ? (
            <p className="soft">Aucun appel noté avec cette personne.</p>
          ) : (
            <ul className="list" aria-label="Appels notés" style={{ gap: 4 }}>
              {calls.map((c) => (
                <li key={c.id} className="row">
                  <span className="truncate">{c.note || "Appel"}</span>
                  <span className="mono tiny muted">{day.format(new Date(c.at))}</span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="lbl tiny">Consigner un appel</h3>
          <InteractionForm personId={personId} />
        </div>
      </Dialog>
    </>
  );
}
