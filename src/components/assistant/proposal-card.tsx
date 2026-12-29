"use client";

import { useState } from "react";
import { confetti } from "../effects";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Une proposition de l'IA (assistant, Siri, automatisation) : la phrase est
 * écrite par SYLAS à partir des paramètres vérifiés. Rien n'est exécuté avant
 * « Valider ».
 */
export type ProposalView = {
  id: string;
  summary: string;
  source: "assistant" | "siri" | "automation" | "agent";
  status: "proposed" | "accepted" | "rejected" | "failed" | "expired";
  error: string | null;
};

const SOURCE: Record<ProposalView["source"], string> = {
  assistant: "Assistant",
  siri: "Siri",
  automation: "Automatisation",
  agent: "Agent",
};
const STATUS: Record<ProposalView["status"], string> = {
  proposed: "En attente",
  accepted: "Validée",
  rejected: "Refusée",
  failed: "Échouée",
  expired: "Expirée",
};

export function ProposalCard({ proposal, onDecided }: { proposal: ProposalView; onDecided?: (p: ProposalView) => void }) {
  const { busy, error, run } = useAction();
  const [current, setCurrent] = useState(proposal);
  // Le choix s'affiche au clic, sans attendre l'écriture puis la relecture de la page (demande du 29/12/2026) ;
  // la réponse du serveur le confirme, un échec remet la proposition en attente avec son message.
  const [chosen, setChosen] = useState<"accepted" | "rejected" | null>(null);
  // `place` : où était « Valider » au clic, le bouton disparaissant aussitôt.
  const decide = async (decision: "accept" | "reject", place?: DOMRect) => {
    setChosen(decision === "accept" ? "accepted" : "rejected");
    const ok = await run(async () => {
      const { proposal: next } = await api<{ proposal: ProposalView }>(`/api/assistant/proposals/${current.id}`, { body: { decision } });
      if (next.status === "accepted" && place) confetti(place, 14);
      setCurrent(next);
      onDecided?.(next);
    });
    if (!ok) setChosen(null);
  };
  const status = current.status === "proposed" && chosen ? chosen : current.status;
  return (
    <div className="proposal" data-status={status}>
      <p className="mono tiny muted">
        {SOURCE[current.source]} · {STATUS[status]}
      </p>
      <p>{current.summary}</p>
      {current.status === "failed" && current.error && <p className="tiny warn">Impossible : {current.error}</p>}
      {status === "proposed" && (
        <div className="cluster">
          <button
            type="button"
            className="btn small primary"
            disabled={busy}
            onClick={(event) => void decide("accept", event.currentTarget.getBoundingClientRect())}
          >
            Valider<span className="sr"> : {current.summary}</span>
          </button>
          <button type="button" className="btn small" disabled={busy} onClick={() => void decide("reject")}>
            Refuser<span className="sr"> : {current.summary}</span>
          </button>
        </div>
      )}
      <Feedback error={error} />
    </div>
  );
}
