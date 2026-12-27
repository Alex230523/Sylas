"use client";

import { useState } from "react";
import { formatCents } from "@/domains/finances/format";
import { indexedRentCents } from "@/domains/finances/property-region";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Indexation d'un loyer (ADR 0072) : Alex relève les deux indices santé chez
 * Statbel, SYLAS applique la formule de base. Le bouton n'existe que si la
 * formule de base est bien celle qui s'applique : pour un logement soumis à un
 * facteur de correction, SYLAS montre le plafond et renvoie au calculateur
 * officiel, sans rien enregistrer.
 */
const parse = (raw: string) => {
  const value = Number(raw.replace(/\s/g, "").replace(",", "."));
  return raw.trim() !== "" && Number.isFinite(value) && value > 0 ? value : null;
};

export function IndexationCalculator({
  leaseId,
  baseRentCents,
  currentRentCents,
  baseIndex,
  baseMonthLabel,
  newMonthLabel,
  anniversary,
  canApply,
  blocked,
}: {
  leaseId: string;
  baseRentCents: number;
  currentRentCents: number;
  baseIndex: number | null;
  /** « mai 2024 », ou `null` sans date de signature. */
  baseMonthLabel: string | null;
  newMonthLabel: string;
  /** Anniversaire sur lequel porte l'indexation (AAAA-MM-JJ). */
  anniversary: string;
  /** Faux tant que l'anniversaire n'est pas arrivé, ou quand une formule adaptée s'applique. */
  canApply: boolean;
  /** Pourquoi le loyer calculé ne peut pas être appliqué tel quel. */
  blocked: string | null;
}) {
  const { busy, error, notice, run } = useAction();
  const [base, setBase] = useState(baseIndex === null ? "" : String(baseIndex));
  const [next, setNext] = useState("");
  const from = parse(base);
  const to = parse(next);
  const rent = from !== null && to !== null ? indexedRentCents(baseRentCents, from, to) : null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="form-grid" role="group" aria-label="Indexation du loyer">
        <label className="field">
          <span>Indice santé de départ{baseMonthLabel ? ` (${baseMonthLabel})` : ""}</span>
          <input className="input" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} />
        </label>
        <label className="field">
          <span>Nouvel indice santé ({newMonthLabel})</span>
          <input className="input" inputMode="decimal" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
      </div>
      <p className="tiny" aria-live="polite">
        {rent === null ? (
          <span className="muted">
            Loyer de base : {formatCents(baseRentCents)}. Note les deux indices, pris dans la même base chez Statbel, pour voir le loyer
            indexé.
          </span>
        ) : (
          <>
            {formatCents(baseRentCents)} × {to} ÷ {from} = <b className="mono">{formatCents(rent)}</b> par mois
            {rent !== currentRentCents ? ` (aujourd'hui ${formatCents(currentRentCents)})` : ""}.
          </>
        )}
      </p>
      {blocked && <p className="tiny">{blocked}</p>}
      {canApply && rent !== null && (
        <div>
          <button
            type="button"
            className="btn small"
            disabled={busy || rent === currentRentCents}
            onClick={() =>
              void run(
                () =>
                  api(`/api/finances/baux/${leaseId}`, {
                    method: "PATCH",
                    // Le loyer de base reste celui du contrat : il est noté une fois, à la première indexation.
                    body: { rent: rent / 100, baseRent: baseRentCents / 100, baseIndex: from, lastIndexedOn: anniversary },
                  }),
                "Loyer indexé noté sur le bail.",
              )
            }
          >
            Noter ce loyer sur le bail
          </button>
          <Feedback error={error} notice={notice} />
        </div>
      )}
    </div>
  );
}
