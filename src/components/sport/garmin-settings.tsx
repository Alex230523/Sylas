"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Sport › Garmin (lot 20) : coller la clé de l'API personnelle de
 * Garmin. SYLAS l'essaie avant de la garder, chiffrée ; elle n'est plus
 * jamais affichée.
 */
export function GarminConnectForm({ connected }: { connected: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () => api("/api/sport/garmin", { body: { apiKey: String(data.get("apiKey") ?? "") } }),
          "Garmin est branché : Body Battery et VFC arrivent dans Santé › Mesures dans la minute.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Clé de l&apos;API personnelle</span>
        <input className="input mono" name="apiKey" type="password" autoComplete="off" required maxLength={500} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {connected ? "Remplacer la clé" : "Brancher Garmin"}
        </button>
      </div>
    </form>
  );
}
