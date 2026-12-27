"use client";

import { useState } from "react";
import { formatCents } from "@/domains/finances/format";
import { formatYield } from "@/domains/finances/property-format";
import { simulate } from "@/domains/finances/property-loan";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Simulateur d'achat (ADR 0069) : on change un chiffre, le reste se recalcule
 * dans la page, sans rien écrire. Seul le bouton du bas enregistre quelque
 * chose : le capital, le taux et la durée comme prêt du bien ; pour un projet,
 * aussi le prix, les frais et le loyer attendu sur sa fiche, pour que la
 * comparaison des projets parte des mêmes chiffres.
 */
export type SimulatorStart = {
  price: number | null;
  fees: number | null;
  ownFunds: number | null;
  ratePct: number | null;
  years: number | null;
  rent: number | null;
  chargesYear: number;
};

const FIELDS = [
  { key: "price", label: "Prix (€)" },
  { key: "fees", label: "Frais d'achat (€)" },
  { key: "ownFunds", label: "Apport (€)" },
  { key: "ratePct", label: "Taux annuel (%)" },
  { key: "years", label: "Durée (années)" },
  { key: "rent", label: "Loyer par mois (€)" },
  { key: "chargesYear", label: "Charges par an (€)" },
] as const;
type Key = (typeof FIELDS)[number]["key"];

const parse = (raw: string) => {
  const value = Number(raw.replace(/\s/g, "").replace(",", "."));
  return raw.trim() !== "" && Number.isFinite(value) && value >= 0 ? value : null;
};

export function PurchaseSimulator({
  propertyId,
  start,
  loanId,
  canSave,
  project,
}: {
  propertyId: string;
  start: SimulatorStart;
  /** Le prêt du bien, s'il n'y en a qu'un : « Garder ce prêt » le remplace. */
  loanId: string | null;
  /** Faux quand le bien a plusieurs prêts : le simulateur ne sait pas lequel remplacer. */
  canSave: boolean;
  /** Vrai pour un bien à l'étude : le prix, les frais et le loyer essayés vont aussi sur la fiche. */
  project: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [fields, setFields] = useState<Record<Key, string>>(
    () => Object.fromEntries(FIELDS.map((f) => [f.key, start[f.key] === null ? "" : String(start[f.key])])) as Record<Key, string>,
  );
  const value = (key: Key) => parse(fields[key]);
  const price = value("price");
  const ratePct = value("ratePct");
  const years = value("years");
  const ready = price !== null && price > 0 && ratePct !== null && ratePct <= 30 && years !== null && years > 0 && years <= 50;
  const months = ready ? Math.round(years * 12) : 0;
  const result = ready
    ? simulate({
        priceCents: Math.round(price * 100),
        feesCents: Math.round((value("fees") ?? 0) * 100),
        ownFundsCents: Math.round((value("ownFunds") ?? 0) * 100),
        ratePct,
        months,
        rentCents: Math.round((value("rent") ?? 0) * 100),
        chargesYearCents: Math.round((value("chargesYear") ?? 0) * 100),
      })
    : null;
  const hasRent = (value("rent") ?? 0) > 0;

  return (
    <div className="stack">
      <div className="form-grid" role="group" aria-label="Simulateur d'achat">
        {FIELDS.map((f) => (
          <label key={f.key} className="field">
            <span>{f.label}</span>
            <input
              className="input"
              inputMode="decimal"
              value={fields[f.key]}
              onChange={(event) => setFields((current) => ({ ...current, [f.key]: event.target.value }))}
            />
          </label>
        ))}
      </div>
      {result ? (
        <dl className="fin-cards" aria-label="Résultat de la simulation" aria-live="polite">
          <div>
            <dt>À emprunter</dt>
            <dd className="mono fin-value">{formatCents(result.borrowedCents)}</dd>
            <dd className="fin-note">prix et frais, moins l&apos;apport</dd>
          </div>
          <div>
            <dt>Mensualité</dt>
            <dd className="mono fin-value">{formatCents(result.paymentCents)}</dd>
            <dd className="fin-note">
              pendant {months} mois ; {formatCents(result.interestCents)} d&apos;intérêts en tout
            </dd>
          </div>
          <div>
            <dt>{hasRent ? "Reste par mois" : "Coût par mois"}</dt>
            <dd className="mono fin-value">{formatCents(hasRent ? result.monthlyLeftCents : -result.monthlyLeftCents)}</dd>
            <dd className="fin-note">{hasRent ? "loyer, moins charges et mensualité" : "charges et mensualité, sans loyer"}</dd>
          </div>
          {hasRent && (
            <div>
              <dt>Rendement</dt>
              <dd className="mono fin-value">{formatYield(result.netYieldPct)}</dd>
              <dd className="fin-note">
                net ; {formatYield(result.grossYieldPct)} brut
                {result.cashYieldPct !== null ? ` ; ${formatYield(result.cashYieldPct)} sur l'apport, mensualités payées` : ""}
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="tiny muted">Note au moins un prix, un taux et une durée pour voir la mensualité.</p>
      )}
      <p className="tiny muted">
        Rien n&apos;est enregistré tant que tu essaies des chiffres. Mensualité constante, taux fixe, sans assurance ni frais de dossier :
        l&apos;offre de la banque fait foi.
      </p>
      {canSave && result && result.borrowedCents > 0 && (
        <div>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(
                async () => {
                  if (project) {
                    await api(`/api/finances/biens/${propertyId}`, {
                      method: "PATCH",
                      body: { price, fees: value("fees") ?? 0, expectedRent: value("rent") },
                    });
                  }
                  const body = { principal: result.borrowedCents / 100, ratePct, months };
                  await (loanId
                    ? api(`/api/finances/prets-biens/${loanId}`, { method: "PATCH", body })
                    : api(`/api/finances/biens/${propertyId}/prets`, { body }));
                },
                project ? "Chiffres gardés sur le projet." : "Prêt gardé sur le bien.",
              )
            }
          >
            {project
              ? "Garder ces chiffres sur le projet"
              : loanId
                ? "Remplacer le prêt du bien par celui-ci"
                : "Garder ce prêt sur le bien"}
          </button>
          {project && (
            <p className="tiny muted">
              Garde le prix, les frais, le loyer attendu et le prêt. Les charges se notent dans « Charges par an ».
            </p>
          )}
          <Feedback error={error} notice={notice} />
        </div>
      )}
    </div>
  );
}
