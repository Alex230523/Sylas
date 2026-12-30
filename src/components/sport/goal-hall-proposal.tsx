"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "@/components/link";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Objectif réussi (30/12/2026, demande d'Alex) : SYLAS propose de l'inscrire au Hall of Fame. « Ajouter » coche
 * l'option de la fiche (le trophée est créé une seule fois) ; « Plus tard » retire la proposition, l'option reste
 * dans la fiche.
 */
export type HallProposalView = { goalId: string; title: string; detail: string };

export function GoalHallProposals({ proposals }: { proposals: HallProposalView[] }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [answered, setAnswered] = useState<Record<string, "added" | "later">>({});
  const open = proposals.filter((p) => answered[p.goalId] !== "later");
  if (open.length === 0) return null;

  const answer = async (goalId: string, choice: "added" | "later") => {
    setAnswered((before) => ({ ...before, [goalId]: choice }));
    const body = choice === "added" ? { hallOfFame: true } : { hallDeclined: true };
    const ok = await run(() => api(`/api/sport/objectifs/${goalId}`, { method: "PATCH", body }));
    if (ok) router.refresh();
    else
      setAnswered((before) => {
        const next = { ...before };
        delete next[goalId];
        return next;
      });
  };

  return (
    <section className="panel goal-achieved" aria-label="Objectif réussi">
      <ul className="list">
        {open.map((p) => (
          <li key={p.goalId} className="row" style={{ flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ flex: "1 1 260px", minWidth: 0 }}>
              <b>Objectif réussi : </b>
              <Link href={`/sport/objectifs/${p.goalId}`}>{p.title}</Link>
              <span className="tiny muted"> · {p.detail}</span>
            </span>
            {answered[p.goalId] === "added" ? (
              <span className="tiny acc" role="status">
                ✓ Ajouté au Hall of Fame
              </span>
            ) : (
              <span className="cluster">
                <button type="button" className="btn" disabled={busy} onClick={() => answer(p.goalId, "added")}>
                  Ajouter au Hall of Fame<span className="sr"> : {p.title}</span>
                </button>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => answer(p.goalId, "later")}>
                  Plus tard<span className="sr"> : {p.title}</span>
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <Feedback error={error} />
    </section>
  );
}
