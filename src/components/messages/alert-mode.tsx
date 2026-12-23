"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

export type AlertChoice = "default" | "notify" | "always" | "silent";
export const ALERT_CHOICES: Record<AlertChoice, string> = {
  default: "Comme le réglage général",
  notify: "Alerter",
  always: "Alerter, même pendant la tranquillité",
  silent: "Silencieux",
};

/** L'alerte d'une conversation, réglée sur place ; elle vaut dès la prochaine relève. */
export function ThreadAlertChoice({ threadId, value, privateMode }: { threadId: string; value: AlertChoice; privateMode: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      <label className="field">
        <span>Alerte pour cette conversation</span>
        <select
          className="select"
          defaultValue={value}
          disabled={busy}
          onChange={(e) => {
            const mode = e.target.value;
            void run(
              () => api("/api/messages/alertes/regle", { body: { on: { scope: "conversation", target: threadId }, mode } }),
              "Alerte réglée.",
            );
          }}
        >
          {(Object.keys(ALERT_CHOICES) as AlertChoice[]).map((c) => (
            <option key={c} value={c}>
              {ALERT_CHOICES[c]}
            </option>
          ))}
        </select>
      </label>
      {privateMode && <p className="tiny muted">Conversation en mode privé : aucune alerte, quel que soit ce choix.</p>}
      <p className="tiny muted">Les messages arrivent toujours dans SYLAS ; seule l&apos;alerte change.</p>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
