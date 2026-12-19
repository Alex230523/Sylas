"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Messages › Slack (lot 20) : coller le jeton utilisateur de
 * l'application interne créée dans l'espace Slack. SYLAS l'essaie avant de le
 * garder, chiffré ; il n'est plus jamais affiché.
 */
export function SlackConnectForm({ connected }: { connected: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () => api<{ team: string }>("/api/slack", { body: { token: String(data.get("token") ?? "") } }),
          "Slack est branché : ce qui t'attend arrive dans « Qui attend quoi » dans les minutes qui viennent.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Jeton utilisateur (User OAuth Token)</span>
        <input
          className="input mono"
          name="token"
          type="password"
          autoComplete="off"
          required
          maxLength={300}
          placeholder="xoxp-…"
          aria-describedby="slack-help"
        />
      </label>
      <p id="slack-help" className="tiny muted">
        À copier sur api.slack.com/apps, dans l&apos;application interne créée pour SYLAS (OAuth &amp; Permissions). Lecture seule : SYLAS
        n&apos;écrit jamais dans Slack. Pas à pas : runbook « brancher Slack ».
      </p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {connected ? "Remplacer le jeton" : "Brancher Slack"}
        </button>
      </div>
    </form>
  );
}
