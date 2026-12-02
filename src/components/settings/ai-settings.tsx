"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Réglages › IA : clé Claude (jamais réaffichée), plafond mensuel, lieu de la météo. */
export function ApiKeyForm({ source, hint }: { source: "server" | "sylas" | null; hint: string | null }) {
  const { busy, error, notice, run } = useAction();
  if (source === "server") {
    return (
      <p className="soft">
        Clé fixée par le serveur (ANTHROPIC_API_KEY), se terminant par …{hint}. Elle passe devant toute clé saisie ici.
      </p>
    );
  }
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () => api("/api/ai/key", { method: "PUT", body: { key: String(data.get("key") ?? "") } }),
          "Clé enregistrée (chiffrée).",
        );
        if (ok) form.reset();
      })}
    >
      <p className="tiny soft">
        {source === "sylas"
          ? `Clé enregistrée, se terminant par …${hint}.`
          : "Aucune clé : le tri, les brouillons et l'assistant attendent."}
      </p>
      <label className="field">
        <span>Clé API Anthropic {source === "sylas" && "(remplace l'actuelle)"}</span>
        <input className="input" name="key" type="password" required autoComplete="off" placeholder="sk-ant-…" />
      </label>
      <div className="cluster">
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer la clé
        </button>
        {source === "sylas" && (
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Retirer la clé ? L'IA s'arrête jusqu'à la prochaine clé."))
                void run(() => api("/api/ai/key", { method: "PUT", body: { key: null } }), "Clé retirée.");
            }}
          >
            Retirer la clé
          </button>
        )}
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

export function BudgetForm({ budget }: { budget: number }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      style={{ alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api("/api/ai/settings", { method: "PATCH", body: { monthlyBudgetUsd: Number(data.get("budget")) } }),
          "Plafond enregistré.",
        );
      })}
    >
      <label className="field">
        <span>Plafond mensuel (dollars US)</span>
        <input className="input" name="budget" type="number" min={0} max={1000} step={0.5} required defaultValue={budget} />
      </label>
      <button type="submit" className="btn" disabled={busy}>
        Enregistrer
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function WeatherForm({ place }: { place: { label: string; latitude: number; longitude: number } }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/ai/settings", {
              method: "PATCH",
              body: {
                weather: {
                  label: String(data.get("label") ?? ""),
                  latitude: Number(data.get("latitude")),
                  longitude: Number(data.get("longitude")),
                },
              },
            }),
          "Lieu enregistré.",
        );
      })}
    >
      <label className="field">
        <span>Lieu</span>
        <input className="input" name="label" required maxLength={80} defaultValue={place.label} />
      </label>
      <label className="field">
        <span>Latitude</span>
        <input className="input" name="latitude" type="number" step="0.00001" min={-90} max={90} required defaultValue={place.latitude} />
      </label>
      <label className="field">
        <span>Longitude</span>
        <input
          className="input"
          name="longitude"
          type="number"
          step="0.00001"
          min={-180}
          max={180}
          required
          defaultValue={place.longitude}
        />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer le lieu
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}
