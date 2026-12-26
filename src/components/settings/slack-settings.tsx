"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

const TYPES = {
  public_channel: { label: "publics", scope: "channels:read" },
  private_channel: { label: "privés", scope: "groups:read" },
} as const;

/** Les canaux relevés, ou l'autorisation qui leur manque (18A). */
export function SlackChannels({ channels }: { channels?: { count: number; missing: (keyof typeof TYPES)[] } }) {
  if (!channels) return null;
  const missing = channels.missing.map((m) => TYPES[m]);
  return (
    <p>
      {missing.length < 2 &&
        `${channels.count} ${channels.count > 1 ? "canaux dont tu es membre" : "canal dont tu es membre"} : choisis lesquels relever dans « Conversations relevées ». `}
      {missing.length > 0 && (
        <>
          Canaux {missing.map((m) => m.label).join(" et ")} non relevés : ajoute{" "}
          {missing.map((m, i) => (
            <span key={m.scope}>
              {i > 0 && " et "}
              <code>{m.scope}</code>
            </span>
          ))}{" "}
          à l&apos;application Slack, réinstalle-la, puis remplace le jeton ici.
        </>
      )}
    </p>
  );
}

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
          "Slack est branché : ce qui t'attend arrive dans « À traiter » dans les minutes qui viennent.",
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
