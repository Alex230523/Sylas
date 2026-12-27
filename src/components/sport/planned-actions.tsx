"use client";

import Link from "@/components/link";
import { useState } from "react";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Une séance prévue (plan unique 42) : « C'est fait » sans montre (la montre
 * la rapproche seule), l'annuler, ou annuler la suite de sa série. Annuler
 * supprime aussi son rendez-vous de l'agenda.
 */
export function PlannedSessionActions({
  id,
  label,
  canComplete,
  inSeries,
}: {
  id: string;
  label: string;
  canComplete: boolean;
  inSeries: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [cancelled, setCancelled] = useState(false);
  const cancel = async (scope: "one" | "following") => {
    const question =
      scope === "one"
        ? `Annuler « ${label} » et son rendez-vous ?`
        : `Annuler « ${label} » et les suivantes de la série, avec leurs rendez-vous ?`;
    if (!window.confirm(question)) return;
    // Pas de relecture : la fiche d'une séance annulée n'existe plus, la page deviendrait « introuvable » sans confirmation.
    if (await run(() => api(`/api/sport/prevues/${id}/annuler`, { body: { scope } }), "", { refresh: false })) setCancelled(true);
  };
  if (cancelled)
    return (
      <p role="status">
        Séance annulée. <Link href="/sport">Revenir à Sport</Link>
      </p>
    );
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="cluster">
        {canComplete && (
          <button
            type="button"
            className="btn small primary"
            disabled={busy}
            onClick={() => void run(() => api(`/api/sport/prevues/${id}/faite`, { body: {} }), "Séance faite.")}
          >
            C&apos;est fait
          </button>
        )}
        <button type="button" className="btn small" disabled={busy} onClick={() => void cancel("one")}>
          Annuler cette séance
        </button>
        {inSeries && (
          <button type="button" className="btn small danger" disabled={busy} onClick={() => void cancel("following")}>
            Annuler celle-ci et la suite
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
