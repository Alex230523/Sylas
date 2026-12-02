"use client";

import { useState } from "react";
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
  source: "assistant" | "siri" | "automation";
  status: "proposed" | "accepted" | "rejected" | "failed" | "expired";
  error: string | null;
};

const SOURCE: Record<ProposalView["source"], string> = { assistant: "Assistant", siri: "Siri", automation: "Automatisation" };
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
  const decide = (decision: "accept" | "reject") =>
    run(async () => {
      const { proposal: next } = await api<{ proposal: ProposalView }>(`/api/assistant/proposals/${current.id}`, { body: { decision } });
      setCurrent(next);
      onDecided?.(next);
    });
  return (
    <div className="proposal" data-status={current.status}>
      <p className="mono tiny muted">
        {SOURCE[current.source].toUpperCase()} · {STATUS[current.status].toUpperCase()}
      </p>
      <p>{current.summary}</p>
      {current.status === "failed" && current.error && <p className="tiny warn">Impossible : {current.error}</p>}
      {current.status === "proposed" && (
        <div className="cluster">
          <button type="button" className="btn small primary" disabled={busy} onClick={() => void decide("accept")}>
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
