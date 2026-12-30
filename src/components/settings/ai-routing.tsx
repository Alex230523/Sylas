"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › IA, lot 18 (ADR 0048) : les fournisseurs et les données qu'ils
 * peuvent recevoir, puis le modèle de chaque usage et son secours. La
 * politique s'applique à chaque appel : un usage routé vers un fournisseur
 * qui ne reçoit pas ses données part au secours, ou ne part pas.
 */
export type CategoryOption = { id: string; label: string };
export type ProviderView = {
  id: "anthropic" | "ollama";
  label: string;
  enabled: boolean;
  categories: string[];
  baseUrl: string | null;
  /** L'adresse vient du serveur (`SYLAS_OLLAMA_URL`) : elle ne se change pas ici. */
  urlFromServer: boolean;
};
export type RouteView = {
  purpose: string;
  label: string;
  data: string[];
  primary: string;
  fallback: string | null;
  custom: boolean;
  defaultModel: string;
};

export function ProviderForm({ provider, categories }: { provider: ProviderView; categories: CategoryOption[] }) {
  const { busy, error, notice, run } = useAction();
  const [models, setModels] = useState<string[] | null>(null);
  return (
    <form
      className="stack"
      style={{ gap: 10 }}
      aria-label={`Réglages de ${provider.label}`}
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api("/api/ai/fournisseurs", {
              method: "PUT",
              body: {
                provider: provider.id,
                enabled: data.get("enabled") === "on",
                categories: data.getAll("categories").map(String),
                baseUrl: provider.id === "ollama" && !provider.urlFromServer ? String(data.get("baseUrl") ?? "").trim() || null : null,
              },
            }),
          "Fournisseur enregistré.",
        ),
      )}
    >
      <label className="toggle">
        <input type="checkbox" name="enabled" defaultChecked={provider.enabled} />
        <span>Activé</span>
      </label>
      {provider.id === "ollama" && (
        <label className="field">
          <span>Adresse d&apos;Ollama</span>
          <input
            className="input"
            name="baseUrl"
            defaultValue={provider.baseUrl ?? ""}
            disabled={provider.urlFromServer}
            placeholder="http://host.docker.internal:11434"
            maxLength={200}
          />
          {provider.urlFromServer && <span className="tiny soft">Fixée par le serveur (SYLAS_OLLAMA_URL).</span>}
        </label>
      )}
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="tiny soft">
          Données qu&apos;il peut recevoir (« Sport et forme » ne sert qu&apos;au conseil sport, et seulement si tu la coches ; le reste de
          la santé ne part chez aucun fournisseur)
        </legend>
        <div className="cluster">
          {categories.map((c) => (
            <label key={c.id} className="toggle">
              <input type="checkbox" name="categories" value={c.id} defaultChecked={provider.categories.includes(c.id)} />
              <span>{c.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="cluster">
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer<span className="sr"> {provider.label}</span>
        </button>
        {provider.id === "ollama" && provider.baseUrl && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run(async () => setModels((await api<{ models: string[] }>("/api/ai/ollama")).models), "Ollama répond.")}
          >
            Tester Ollama
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} />
      {models && (
        <p className="tiny" role="status">
          {models.length ? `Modèles installés : ${models.join(", ")}.` : "Aucun modèle installé (ollama pull …)."}
        </p>
      )}
    </form>
  );
}

export function RoutesTable({ routes, targets }: { routes: RouteView[]; targets: { value: string; label: string }[] }) {
  const { busy, error, notice, run } = useAction();
  const save = (route: RouteView, primary: string | null, fallback: string | null) => {
    const target = (value: string | null) => {
      if (!value) return null;
      const at = value.indexOf(":");
      return { provider: value.slice(0, at), model: value.slice(at + 1) };
    };
    void run(
      () =>
        api("/api/ai/routes", { method: "PUT", body: { purpose: route.purpose, primary: target(primary), fallback: target(fallback) } }),
      "Modèle enregistré.",
    );
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <Feedback error={error} notice={notice} />
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Usage</th>
              <th scope="col">Données</th>
              <th scope="col">Modèle</th>
              <th scope="col">Secours</th>
            </tr>
          </thead>
          <tbody>
            {routes.map((r) => (
              <tr key={r.purpose}>
                <td>{r.label}</td>
                <td className="tiny">{r.data.join(", ")}</td>
                <td>
                  <select
                    className="select"
                    aria-label={`Modèle pour ${r.label}`}
                    value={r.custom ? r.primary : ""}
                    disabled={busy}
                    onChange={(e) => save(r, e.target.value || null, e.target.value ? r.fallback : null)}
                  >
                    <option value="">Par défaut : {r.defaultModel}</option>
                    {targets.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    className="select"
                    aria-label={`Secours pour ${r.label}`}
                    value={r.fallback ?? ""}
                    disabled={busy || !r.custom}
                    onChange={(e) => save(r, r.primary, e.target.value || null)}
                  >
                    <option value="">Aucun</option>
                    {targets
                      .filter((t) => t.value !== r.primary)
                      .map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
