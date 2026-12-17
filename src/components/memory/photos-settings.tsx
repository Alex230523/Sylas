"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Photos (lot 6) : brancher Immich avec une clé d'API. SYLAS
 * essaie la clé avant de l'enregistrer ; elle n'est jamais réaffichée.
 */
export function ImmichForm({ connected, baseUrl, publicUrl }: { connected: boolean; baseUrl: string | null; publicUrl: string | null }) {
  const { busy, error, notice, run, setNotice } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          baseUrl: String(data.get("baseUrl") ?? "").trim() || undefined,
          publicUrl: String(data.get("publicUrl") ?? "").trim() || null,
          apiKey: String(data.get("apiKey") ?? "").trim(),
        };
        let version = "";
        const ok = await run(async () => {
          version = (await api<{ version: string }>("/api/voyages/immich", { body })).version;
        });
        if (ok) {
          form.reset();
          setNotice(`Immich ${version} branché : les photos des voyages arrivent dans la minute.`);
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Adresse d&apos;Immich sur le NAS</span>
          <input className="input mono" name="baseUrl" type="url" defaultValue={baseUrl ?? "http://immich-server:2283"} />
        </label>
        <label className="field">
          <span>Adresse ouverte dans le navigateur (facultatif)</span>
          <input
            className="input mono"
            name="publicUrl"
            type="url"
            defaultValue={publicUrl ?? ""}
            placeholder="https://nas.exemple.ts.net:8030"
          />
        </label>
        <label className="field">
          <span>Clé d&apos;API (asset.read et asset.view)</span>
          <input className="input mono" name="apiKey" type="password" autoComplete="off" required minLength={20} maxLength={200} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {connected ? "Remplacer la clé" : "Brancher Immich"}
        </button>
      </div>
    </form>
  );
}

export function ImmichDisconnect() {
  const { busy, error, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn danger"
          disabled={busy}
          onClick={() =>
            window.confirm("Débrancher Immich ? La clé est effacée ; les photos déjà rattachées aux voyages restent listées.") &&
            void run(() => api("/api/voyages/immich", { method: "DELETE" }))
          }
        >
          Débrancher Immich
        </button>
      </div>
      <Feedback error={error} />
    </div>
  );
}
