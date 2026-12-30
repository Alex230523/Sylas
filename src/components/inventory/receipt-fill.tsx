"use client";

import { useState } from "react";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

type Outcome =
  | { status: "done"; filled: string[]; kept: string[]; merchant: string | null; legalWarranty: boolean }
  | { status: "not_found" | "unreadable" | "skipped"; reason: string };

const LABELS: Record<string, string> = {
  purchasedOn: "date d'achat",
  price: "prix",
  brand: "marque",
  model: "modèle",
  serial: "numéro de série",
  warrantyUntil: "fin de garantie",
};
const list = (fields: string[]) => fields.map((f) => LABELS[f] ?? f).join(", ");

/**
 * « Remplir la fiche » depuis le ticket ou la facture relié à l'objet (30/12/2026) : le texte du PDF part chez
 * Claude, masqué ; seuls les champs vides de la fiche sont remplis, et l'écran dit lesquels.
 */
export function ReceiptFill({ objectId, documentId, title }: { objectId: string; documentId: string; title: string }) {
  const { busy, error, run } = useAction();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(async () =>
            setOutcome(await api<Outcome>(`/api/inventaire/objets/${objectId}/documents/${documentId}/lire`, { body: {} })),
          )
        }
      >
        {busy ? "Lecture…" : "Remplir la fiche"}
        <span className="sr"> depuis {title}</span>
      </button>
      {outcome && (
        <p className="tiny" role="status" style={{ margin: 0, flexBasis: "100%" }}>
          {outcome.status !== "done"
            ? `Rien n'a été rempli : ${outcome.reason}.`
            : outcome.filled.length === 0
              ? `Rien à remplir : ${outcome.kept.length ? `la fiche a déjà ${list(outcome.kept)}` : "le document ne dit rien de plus"}.`
              : `Rempli : ${list(outcome.filled)}${outcome.merchant ? ` (${outcome.merchant})` : ""}.${
                  outcome.legalWarranty ? " Garantie : deux ans à partir de l'achat, la garantie légale." : ""
                }${outcome.kept.length ? ` Laissé tel quel : ${list(outcome.kept)}.` : ""} Vérifie la fiche.`}
        </p>
      )}
      <Feedback error={error} />
    </>
  );
}
