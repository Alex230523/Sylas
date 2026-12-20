"use client";

import { useState, type ReactNode } from "react";
import { PAYOUT_KINDS, PAYOUT_LABELS, type PayoutKind } from "@/domains/business/format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Plan unique 34 : les gestes de « Ce que Prêt me rapporte » — noter, corriger, rapprocher un
 * versement, valider un repère fiscal, changer d'exercice. Le précompte est celui du relevé : laissé
 * vide, il est « pas encore connu », jamais deviné.
 */

const value = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
const money = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });
const day = (iso: string) => iso.split("-").reverse().join("/");

/** Le taux saisi en %, ou null quand le champ est vide (précompte pas encore connu). */
function rateOf(data: FormData): number | null {
  const raw = value(data, "withholding").replace(",", ".");
  return raw === "" ? null : Number(raw) / 100;
}

type Defaults = Record<PayoutKind, number | null>;

function PayoutFields({
  kind,
  setKind,
  paidOn,
  grossEur,
  rate,
  hint,
}: {
  kind: PayoutKind;
  setKind: (k: PayoutKind) => void;
  paidOn: string;
  grossEur?: number;
  rate: number | null;
  hint: string;
}) {
  return (
    <>
      <label className="field">
        <span>Nature</span>
        <select className="input select" name="kind" value={kind} onChange={(e) => setKind(e.target.value as PayoutKind)}>
          {PAYOUT_KINDS.map((k) => (
            <option key={k} value={k}>
              {PAYOUT_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Reçu le</span>
        <input className="input" name="paidOn" type="date" required defaultValue={paidOn} />
      </label>
      <label className="field">
        <span>Montant brut (€)</span>
        <input className="input" name="grossEur" type="number" min={0.01} step={0.01} required defaultValue={grossEur} />
      </label>
      <label className="field">
        <span>Précompte retenu (%)</span>
        <input
          key={kind}
          className="input"
          name="withholding"
          type="number"
          min={0}
          max={100}
          step={0.1}
          defaultValue={rate === null ? "" : Math.round(rate * 1000) / 10}
          aria-describedby={`${hint}-hint`}
        />
        <small id={`${hint}-hint`} className="tiny soft">
          Celui de ton relevé. Vide : pas encore connu.
        </small>
      </label>
    </>
  );
}

/** Noter un versement : le précompte n'est proposé que depuis un repère validé. */
export function PayoutForm({ contextId, today, defaults }: { contextId: string; today: string; defaults: Defaults }) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<PayoutKind>("royalties");
  return (
    <form
      className="form-grid"
      aria-label="Noter un versement"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/business/payouts", {
              body: {
                contextId,
                kind: value(data, "kind"),
                paidOn: value(data, "paidOn"),
                grossEur: Number(value(data, "grossEur")),
                withholdingRate: rateOf(data),
              },
            }),
          "Versement noté.",
        );
        if (ok) form.reset();
      })}
    >
      <PayoutFields kind={kind} setKind={setKind} paidOn={today} rate={defaults[kind]} hint="pw-new-payout" />
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Noter le versement
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

/** Corriger un versement déjà noté (un montant tapé de travers, le précompte enfin connu). */
export function PayoutCorrectForm({
  payout,
}: {
  payout: { id: string; kind: PayoutKind; paidOn: string; grossEur: number; withholdingRate: number | null };
}) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<PayoutKind>(payout.kind);
  return (
    <form
      className="form-grid"
      aria-label={`Corriger le versement du ${day(payout.paidOn)}`}
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api(`/api/business/payouts/${payout.id}`, {
              method: "PATCH",
              body: {
                kind: value(data, "kind"),
                paidOn: value(data, "paidOn"),
                grossEur: Number(value(data, "grossEur")),
                withholdingRate: rateOf(data),
              },
            }),
          "Versement corrigé.",
        ),
      )}
    >
      <PayoutFields
        kind={kind}
        setKind={setKind}
        paidOn={payout.paidOn}
        grossEur={payout.grossEur}
        rate={kind === payout.kind ? payout.withholdingRate : null}
        hint={`pw-fix-${payout.id}`}
      />
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer la correction
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

/** Rapprocher un versement d'une rentrée du compte personnel (jamais du compte de la société). */
export function PayoutReceiptForm({
  payoutId,
  label,
  candidates,
}: {
  payoutId: string;
  label: string;
  candidates: { transactionItemId: string; bookedOn: string; amountEur: number; payee: string | null; account: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  if (!candidates.length) return <p className="tiny soft">Aucune rentrée du compte personnel à rapprocher.</p>;
  return (
    <form
      className="cluster"
      aria-label={`Rapprocher : ${label}`}
      onSubmit={submitHandler((data) =>
        run(
          () => api(`/api/business/payouts/${payoutId}/rapprochement`, { body: { transactionItemId: value(data, "transaction") } }),
          "Versement rapproché.",
        ),
      )}
    >
      <label className="field" style={{ flex: "1 1 260px" }}>
        <span>Rentrée du compte personnel</span>
        <select className="input select" name="transaction" required defaultValue="">
          <option value="" disabled>
            Choisir une rentrée
          </option>
          {candidates.map((c) => (
            <option key={c.transactionItemId} value={c.transactionItemId}>
              {day(c.bookedOn)} · {money.format(c.amountEur)} · {c.payee ?? "sans bénéficiaire"} · {c.account}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Rapprocher
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function UnlinkReceiptButton({ payoutId, label }: { payoutId: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(() => api(`/api/business/payouts/${payoutId}/rapprochement`, { method: "DELETE" }), "Rapprochement défait.")
        }
      >
        Défaire<span className="sr"> le rapprochement de {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

/** Valider (ou dévalider) un repère : la valeur est celle du relevé, le serveur ne lit que sa clé et son année. */
export function TaxValidateButton({
  validationKey,
  incomeYear,
  validated,
  label,
}: {
  validationKey: string;
  incomeYear: number;
  validated: boolean;
  label: string;
}) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(
            () => api("/api/business/reperes-fiscaux", { body: { key: validationKey, incomeYear, validated: !validated } }),
            validated ? "Repère remis à valider." : "Repère validé.",
          )
        }
      >
        {validated ? "Retirer la validation" : "Valider"}
        <span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

/** Changer d'exercice sans quitter la fenêtre : tous les exercices sont rendus, un seul est montré. */
export function YearTabs({ initial, years }: { initial: number; years: { year: number; content: ReactNode }[] }) {
  const [year, setYear] = useState(initial);
  return (
    <>
      {years.length > 1 && (
        <div role="group" aria-label="Exercice" className="segmented">
          {years.map((y) => (
            <button key={y.year} type="button" aria-pressed={year === y.year} onClick={() => setYear(y.year)}>
              {y.year}
            </button>
          ))}
        </div>
      )}
      {years.map((y) => (
        <div key={y.year} data-exercice={y.year} hidden={year !== y.year}>
          {y.content}
        </div>
      ))}
    </>
  );
}
