"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Réglages › Mails : les expéditeurs bloqués et les règles de classement, à retirer d'un geste (V7, étape 11A). */
const SCOPE = { thread: "Fil", address: "Adresse", domain: "Domaine" } as const;
const mails = (n: number) => `${n} mail${n > 1 ? "s" : ""}`;

export function BlockedSenders({ blocked }: { blocked: { sender: string; since: string; mails: number }[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {blocked.length === 0 ? (
        <p className="empty">Personne n&apos;est bloqué. Depuis un mail, « Bloquer… » envoie ses prochains mails dans les Indésirables.</p>
      ) : (
        <ul className="facts-list">
          {blocked.map((b) => (
            <li key={b.sender}>
              <span className="fact-text">
                <span className="mono">{b.sender}</span>
                <span className="tiny soft">
                  {" "}
                  · bloqué le {b.since} · {mails(b.mails)} depuis
                </span>
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                aria-label={`Débloquer ${b.sender}`}
                onClick={() =>
                  void run(
                    () => api("/api/mails/bloques", { method: "DELETE", body: { sender: b.sender } }),
                    "Débloqué. Ses mails déjà rangés restent dans les Indésirables.",
                  )
                }
              >
                Débloquer
              </button>
            </li>
          ))}
        </ul>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}

export type RuleView = {
  id: string;
  scope: keyof typeof SCOPE;
  sender: string | null;
  subject: string | null;
  label: string;
  kind: "project" | "category";
  mails: number;
};

export function MailRules({ rules }: { rules: RuleView[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {rules.length === 0 ? (
        <p className="empty">Aucune règle. Depuis un mail, « Classer… » range un fil, une adresse ou un domaine.</p>
      ) : (
        <ul className="facts-list">
          {rules.map((r) => {
            const name = r.sender ?? (r.subject || "(sans objet)");
            return (
              <li key={r.id}>
                <span className="fact-text">
                  <span className="tiny soft">{SCOPE[r.scope]} · </span>
                  <span className={r.sender ? "mono" : undefined}>{name}</span>
                  <span className="tiny soft">
                    {" "}
                    → {r.label}
                    {r.kind === "category" ? ` · ${mails(r.mails)}` : ""}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  aria-label={`Retirer la règle ${name} vers ${r.label}`}
                  onClick={() =>
                    void run(
                      () => api("/api/mails/regles", { method: "DELETE", body: { id: r.id } }),
                      r.kind === "category"
                        ? "Règle retirée, avec ce qu'elle avait rangé."
                        : "Règle retirée. Les mails gardent leur projet.",
                    )
                  }
                >
                  Retirer
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
