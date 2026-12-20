"use client";

import { useState } from "react";
import { CLAIM_STATUS_LABELS, nextStatuses, TRIGGER_KINDS, type ClaimStatus } from "@/domains/documents/employment-insurance";
import { formatDayYear } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Demandes de remboursement (plan unique 38). SYLAS n'envoie rien : chaque
 * état est ce qu'Alex déclare. Le rappel, s'il y en a un, est une tâche au
 * titre neutre ; il se calcule à partir du fait et de la clause vérifiée.
 */

export type ClaimView = {
  id: string;
  status: ClaimStatus;
  triggerKind: keyof typeof TRIGGER_KINDS;
  triggerOn: string;
  guarantee: string;
  delayClause: string | null;
  deadlineOn: string | null;
  reminderOn: string | null;
  reminderCancelled: boolean;
  proofs: { text: string; done: boolean }[];
  note: string | null;
  sentOn: string | null;
  complementDueOn: string | null;
  amountCents: number | null;
};

/** Ouvrir une demande : garantie et délai choisis parmi les lignes VÉRIFIÉES seulement. */
export function NewClaim({
  documentId,
  guarantees,
  deadlines,
  today,
}: {
  documentId: string;
  guarantees: string[];
  deadlines: string[];
  today: string;
}) {
  const { busy, error, notice, run } = useAction();
  if (!guarantees.length) {
    return <p className="tiny soft">Aucune garantie vérifiée : vérifie ou saisis les garanties avant d&apos;ouvrir une demande.</p>;
  }
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api(`/api/documents/${documentId}/couverture/demandes`, {
              body: {
                triggerKind: String(data.get("triggerKind")),
                triggerOn: String(data.get("triggerOn")),
                guarantee: String(data.get("guarantee")),
                delayClause: String(data.get("delayClause") ?? "") || null,
                note: String(data.get("note") ?? "") || null,
              },
            }),
          "Demande ouverte : rien n'a été envoyé.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Fait</span>
          <select className="select" name="triggerKind" defaultValue="hospitalisation">
            {Object.entries(TRIGGER_KINDS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Date du fait</span>
          <input className="input" type="date" name="triggerOn" max={today} required />
        </label>
      </div>
      <label className="field">
        <span>Garantie concernée (vérifiée)</span>
        <select className="select" name="guarantee" required>
          {guarantees.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Délai à respecter (vérifié)</span>
        <select className="select" name="delayClause" defaultValue="">
          <option value="">Je ne sais pas : pas de rappel</option>
          {deadlines.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Note (chiffrée)</span>
        <input className="input" name="note" maxLength={2000} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Ouvrir la demande
        </button>
      </div>
    </form>
  );
}

const ACTION_LABELS: Record<ClaimStatus, string> = {
  to_prepare: "Revenir à « à préparer »",
  sent: "J'ai envoyé",
  info_requested: "Complément demandé",
  reimbursed: "Remboursé",
  refused: "Refusé",
};

export function ClaimCard({ claim, today }: { claim: ClaimView; today: string }) {
  const { busy, error, notice, run } = useAction();
  const [next, setNext] = useState<ClaimStatus | null>(null);
  const url = `/api/remboursements/${claim.id}`;
  const name = `${TRIGGER_KINDS[claim.triggerKind]} du ${formatDayYear(claim.triggerOn)}`;
  return (
    <li className="claim-item stack" data-status={claim.status}>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <b>{name}</b> · {claim.guarantee}
        </span>
        <span className="chip" data-tone={claim.status === "refused" ? "warning" : undefined}>
          {CLAIM_STATUS_LABELS[claim.status]}
        </span>
      </div>
      {claim.deadlineOn ? (
        <p className="tiny" style={{ margin: 0 }}>
          À envoyer avant le <b>{formatDayYear(claim.deadlineOn)}</b> (« {claim.delayClause} »).
        </p>
      ) : (
        <p className="tiny claim-warning" style={{ margin: 0 }}>
          Échéance inconnue : aucune clause de délai vérifiée n&apos;a été choisie. Aucun rappel n&apos;est posé.
        </p>
      )}
      {claim.reminderOn && (
        <p className="tiny muted">Rappel le {formatDayYear(claim.reminderOn)} (dans tes tâches, sous un titre neutre).</p>
      )}
      {claim.reminderCancelled && <p className="tiny muted">Rappel annulé.</p>}
      {claim.sentOn && <p className="tiny muted">Envoyé le {formatDayYear(claim.sentOn)}.</p>}
      {claim.complementDueOn && claim.status === "info_requested" && (
        <p className="tiny">Complément à envoyer avant le {formatDayYear(claim.complementDueOn)}.</p>
      )}
      {claim.amountCents !== null && <p className="tiny">Remboursé : {(claim.amountCents / 100).toFixed(2).replace(".", ",")} €</p>}
      {claim.proofs.length > 0 && (
        <fieldset className="stack" style={{ gap: 4 }}>
          <legend className="tiny">Justificatifs</legend>
          {claim.proofs.map((p, i) => (
            <label key={i} className="cluster">
              <input
                type="checkbox"
                className="toggle"
                checked={p.done}
                disabled={busy}
                onChange={(e) => void run(() => api(`${url}/justificatifs`, { method: "PUT", body: { index: i, done: e.target.checked } }))}
              />
              <span>{p.text}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="cluster">
        {nextStatuses(claim.status).map((s) => (
          <button key={s} type="button" className="btn small" disabled={busy} onClick={() => setNext(s)}>
            {ACTION_LABELS[s]}
            <span className="sr"> : {name}</span>
          </button>
        ))}
        {(claim.reminderOn || claim.reminderCancelled) && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(
                () => api(`${url}/rappel`, { method: "PUT", body: { cancelled: !claim.reminderCancelled } }),
                claim.reminderCancelled ? "Rappel rétabli." : "Rappel annulé.",
              )
            }
          >
            {claim.reminderCancelled ? "Rétablir le rappel" : "Annuler le rappel"}
            <span className="sr"> : {name}</span>
          </button>
        )}
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={() =>
            window.confirm("Supprimer cette demande ? Son rappel est fermé.") && void run(() => api(url, { method: "DELETE" }))
          }
        >
          Supprimer<span className="sr"> : {name}</span>
        </button>
      </div>
      {next && (
        <form
          className="stack"
          onSubmit={submitHandler(async (data) => {
            const body: Record<string, unknown> = { status: next };
            if (next === "sent") body.on = String(data.get("on") || today);
            if (next === "info_requested") body.complementDueOn = String(data.get("complementDueOn") ?? "") || null;
            if (next === "reimbursed") {
              const raw = String(data.get("amount") ?? "")
                .replace(",", ".")
                .trim();
              body.amount = raw ? Number(raw) : null;
            }
            if (await run(() => api(`${url}/etat`, { method: "PUT", body }), "État noté : rien n'a été envoyé par SYLAS.")) setNext(null);
          })}
        >
          {next === "sent" && (
            <label className="field">
              <span>Envoyé le</span>
              <input className="input" type="date" name="on" defaultValue={today} max={today} />
            </label>
          )}
          {next === "info_requested" && (
            <label className="field">
              <span>Complément à envoyer avant (si l&apos;assureur le dit)</span>
              <input className="input" type="date" name="complementDueOn" />
            </label>
          )}
          {next === "reimbursed" && (
            <label className="field">
              <span>Montant reçu (€, facultatif)</span>
              <input className="input" name="amount" inputMode="decimal" />
            </label>
          )}
          <div className="cluster">
            <button type="submit" className="btn small primary" disabled={busy}>
              Confirmer : {CLAIM_STATUS_LABELS[next]}
            </button>
            <button type="button" className="btn small" onClick={() => setNext(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}
      <Feedback error={error} notice={notice} />
    </li>
  );
}
