"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Formulaires d'Objectifs › Finance (ADR 0077) : ajouter un objectif (les
 * champs suivent la sorte choisie), tenir un montant à la main, changer
 * l'état, retirer. Chaque écriture passe par une action.
 */
export type Option = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const amount = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};

const HELP: Record<string, string> = {
  savings: "Le montant se lit dans les comptes cochés ; sans compte, tu le tiens à la main.",
  down_payment: "Comme une épargne, pour un bien à l'étude. Le montant se lit dans les comptes cochés, ou se tient à la main.",
  net_worth: "Calculé comme sur la page Finances : comptes des budgets personnels, plus l'immobilier (valeur moins prêt).",
  budget: "Les dépenses du mois en cours, lues dans Actual, face au plafond. Sans plafond, celui budgété dans Actual.",
};

/** `accounts` : identifiant « connecteur|compte ». `properties` : les biens à l'étude. */
export function FinanceAdd({ kinds, accounts, properties }: { kinds: Option[]; accounts: Option[]; properties: Option[] }) {
  const { busy, error, run } = useAction();
  const [kind, setKind] = useState(kinds[0]?.id ?? "savings");
  const measured = kind === "savings" || kind === "down_payment";
  return (
    <form
      className="form-grid"
      aria-label="Ajouter un objectif de finance"
      onSubmit={submitHandler(async (data, form) => {
        const chosen = data.getAll("account").map((value) => {
          const [connectorId, ...rest] = String(value).split("|");
          return { connectorId, remoteId: rest.join("|") };
        });
        const ok = await run(() =>
          api("/api/objectifs/finance", {
            body: {
              kind,
              title: text(data.get("title")),
              target: amount(data.get("target")),
              targetOn: kind === "budget" ? null : optional(data.get("targetOn")),
              ...(measured ? { accounts: chosen, manual: chosen.length > 0 ? null : amount(data.get("manual")) } : {}),
              ...(kind === "down_payment" ? { propertyId: optional(data.get("propertyId")) } : {}),
            },
          }),
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Sorte</span>
        <select className="select" name="kind" value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
          {kinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Nom</span>
        <input className="input" name="title" required maxLength={200} />
      </label>
      <p className="tiny soft" style={{ gridColumn: "1 / -1", margin: 0 }}>
        {HELP[kind]}
      </p>
      <label className="field">
        <span>{kind === "budget" ? "Plafond du mois (€, facultatif)" : "Montant visé (€)"}</span>
        <input className="input" name="target" inputMode="decimal" required={kind !== "budget"} />
      </label>
      {kind !== "budget" && (
        <label className="field">
          <span>Échéance</span>
          <input className="input" type="date" name="targetOn" />
        </label>
      )}
      {kind === "down_payment" && properties.length > 0 && (
        <label className="field">
          <span>Bien à l&apos;étude</span>
          <select className="select" name="propertyId" defaultValue="">
            <option value="">—</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {measured && accounts.length > 0 && (
        <fieldset style={{ gridColumn: "1 / -1" }}>
          <legend>Comptes dont le solde compte</legend>
          <div className="cluster">
            {accounts.map((a) => (
              <label key={a.id} className="cluster" style={{ gap: 6, minHeight: 44 }}>
                <input type="checkbox" name="account" value={a.id} />
                <span>{a.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {measured && (
        <label className="field">
          <span>Déjà mis de côté (€), si aucun compte</span>
          <input className="input" name="manual" inputMode="decimal" />
        </label>
      )}
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} />
        <button type="submit" className="btn small" disabled={busy}>
          Ajouter l&apos;objectif
        </button>
      </div>
    </form>
  );
}

/** Le montant tenu à la main (épargne ou apport sans compte rattaché). */
export function FinanceManual({ id, euros, title }: { id: string; euros: number; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label={`Montant : ${title}`}
      onSubmit={submitHandler(async (data) => {
        await run(() => api(`/api/objectifs/finance/${id}`, { method: "PATCH", body: { manual: amount(data.get("manual")) ?? 0 } }));
      })}
    >
      <label className="field">
        <span>Mis de côté (€)</span>
        <input className="input" name="manual" inputMode="decimal" defaultValue={String(euros)} style={{ width: "9rem" }} />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Mettre à jour<span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </form>
  );
}

export function FinanceStatusButton({ id, status, label, title }: { id: string; status: string; label: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/objectifs/finance/${id}`, { method: "PATCH", body: { status } }))}
      >
        {label}
        <span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

export function FinanceRemove({ id, title }: { id: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => {
          if (!window.confirm(`Retirer l'objectif « ${title} » ?`)) return;
          void run(() => api(`/api/objectifs/finance/${id}`, { method: "DELETE" }));
        }}
      >
        Retirer<span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
