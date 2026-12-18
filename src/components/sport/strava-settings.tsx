"use client";

import { submitHandler } from "../forms";
import { Feedback, LeaveFallback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Sport, Strava (lot 5, ADR 0028) : l'application Strava d'Alex
 * (identifiant et secret), puis l'aller-retour d'autorisation, ou le
 * débranchement (accès retiré chez Strava, cache effacé).
 */
export function StravaAppForm({ clientId }: { clientId: string | null }) {
  const { busy, error, errorCode, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/sport/strava/application", {
              method: "PUT",
              body: { clientId: String(data.get("clientId") ?? ""), clientSecret: String(data.get("clientSecret") ?? "") },
            }),
          "Application Strava enregistrée.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Client ID</span>
          <input className="input mono" name="clientId" required inputMode="numeric" defaultValue={clientId ?? ""} autoComplete="off" />
        </label>
        <label className="field">
          <span>Client Secret</span>
          <input className="input mono" name="clientSecret" type="password" required autoComplete="off" />
        </label>
      </div>
      <Feedback error={error} notice={notice} code={errorCode} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {clientId ? "Remplacer l'application" : "Enregistrer l'application"}
        </button>
      </div>
    </form>
  );
}

export function StravaConnection({ connected }: { connected: boolean }) {
  const { busy, error, errorCode, notice, run, leave, leavingTo } = useAction();
  return (
    <div className="stack">
      <div className="cluster">
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={() =>
            void leave("strava", async () => {
              const { authorizeUrl } = await api<{ authorizeUrl: string }>("/api/sport/strava", { body: {} });
              return authorizeUrl;
            })
          }
        >
          {connected ? "Rebrancher Strava" : "Brancher Strava"}
        </button>
        {connected && (
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={() =>
              window.confirm("Débrancher Strava ? L'accès est retiré chez Strava et le cache de 7 jours est effacé.") &&
              void run(() => api("/api/sport/strava", { method: "DELETE" }), "Strava débranché.")
            }
          >
            Débrancher Strava
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} code={errorCode} />
      <LeaveFallback url={leavingTo} provider="Strava" />
    </div>
  );
}
