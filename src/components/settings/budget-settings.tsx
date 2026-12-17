"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Budget (ADR 0044) : plafonds en euros, coûts fixes, prix des
 * modèles. Les montants sont TTC, par mois civil.
 */
type Settings = { monthlyCapEur: number; aiCapEur: number; usdEurRate: number; aiVatRate: number };

export function CapsForm({ settings }: { settings: Settings }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/budget/settings", {
              method: "PATCH",
              body: {
                monthlyCapEur: Number(data.get("monthlyCapEur")),
                aiCapEur: Number(data.get("aiCapEur")),
                usdEurRate: Number(data.get("usdEurRate")),
                aiVatRate: Number(data.get("aiVatPercent")) / 100,
              },
            }),
          "Plafonds enregistrés.",
        );
      })}
    >
      <label className="field">
        <span>Plafond de SYLAS (€ par mois, TTC)</span>
        <input
          className="input"
          name="monthlyCapEur"
          type="number"
          min={0}
          max={1000}
          step={0.01}
          required
          defaultValue={settings.monthlyCapEur}
        />
      </label>
      <label className="field">
        <span>Part de l&apos;IA (€ par mois)</span>
        <input className="input" name="aiCapEur" type="number" min={0} max={1000} step={0.01} required defaultValue={settings.aiCapEur} />
      </label>
      <label className="field">
        <span>Euros pour un dollar</span>
        <input
          className="input"
          name="usdEurRate"
          type="number"
          min={0.0001}
          max={10}
          step={0.0001}
          required
          defaultValue={settings.usdEurRate}
        />
      </label>
      <label className="field">
        <span>TVA sur la facture de l&apos;IA (%)</span>
        <input
          className="input"
          name="aiVatPercent"
          type="number"
          min={0}
          max={100}
          step={0.01}
          required
          defaultValue={Math.round(settings.aiVatRate * 10000) / 100}
        />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer les plafonds
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

const KINDS = [
  ["hosting", "Hébergement"],
  ["storage", "Stockage"],
  ["domain", "Nom de domaine"],
  ["subscription", "Abonnement"],
  ["other", "Autre"],
] as const;

export function FixedCostForm() {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/budget/fixed-costs", {
              method: "POST",
              body: { label: String(data.get("label") ?? ""), kind: String(data.get("kind")), monthlyEur: Number(data.get("monthlyEur")) },
            }),
          "Coût ajouté.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Nom</span>
        <input className="input" name="label" required maxLength={80} placeholder="Serveur Hetzner CX23" />
      </label>
      <label className="field">
        <span>Sorte</span>
        <select className="select" name="kind" defaultValue="hosting">
          {KINDS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Montant (€ par mois, TTC)</span>
        <input className="input" name="monthlyEur" type="number" min={0} max={1000} step={0.01} required />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter le coût
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

export function FixedCostActions({ id, label, active }: { id: string; label: string; active: boolean }) {
  const { busy, error, run } = useAction();
  return (
    <div className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/budget/fixed-costs/${id}`, { method: "PATCH", body: { active: !active } }))}
      >
        {active ? `Suspendre ${label}` : `Reprendre ${label}`}
      </button>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => {
          if (window.confirm(`Supprimer « ${label} » du budget ?`))
            void run(() => api(`/api/budget/fixed-costs/${id}`, { method: "DELETE" }));
        }}
      >
        Supprimer {label}
      </button>
      <Feedback error={error} />
    </div>
  );
}

type Price = { model: string; checkedOn: string; base: { input: number; output: number; cacheWrite: number; cacheRead: number } };

export function PriceForm({ price, today }: { price: Price; today: string }) {
  const { busy, error, notice, run } = useAction();
  const field = (name: string, label: string, value: number) => (
    <label className="field">
      <span>{label}</span>
      <input className="input" name={name} type="number" min={0} max={1000} step={0.0001} required defaultValue={value} />
    </label>
  );
  return (
    <form
      className="form-grid"
      aria-label={`Prix de ${price.model}`}
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/ai/prices", {
              method: "PUT",
              body: {
                model: price.model,
                inputUsd: Number(data.get("input")),
                outputUsd: Number(data.get("output")),
                cacheWriteUsd: Number(data.get("cacheWrite")),
                cacheReadUsd: Number(data.get("cacheRead")),
                checkedOn: String(data.get("checkedOn")),
              },
            }),
          "Prix enregistrés.",
        );
      })}
    >
      {field("input", "Entrée ($ / M jetons)", price.base.input)}
      {field("output", "Sortie ($ / M jetons)", price.base.output)}
      {field("cacheWrite", "Écriture en cache", price.base.cacheWrite)}
      {field("cacheRead", "Lecture du cache", price.base.cacheRead)}
      <label className="field">
        <span>Relevé le</span>
        <input className="input" name="checkedOn" type="date" required max={today} defaultValue={price.checkedOn} />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer les prix de {price.model}
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}
