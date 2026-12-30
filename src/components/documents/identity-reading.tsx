"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Documents : laisser Claude lire les papiers d'identité en PDF (choix d'Alex du 30/12/2026). Éteint par
 * défaut ; l'allumer demande une connexion récente, l'éteindre non.
 */
export function IdentityReadingToggle({ enabled }: { enabled: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <>
      <label className="toggle">
        <input
          type="checkbox"
          defaultChecked={enabled}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.checked;
            void run(
              () => api("/api/ai/settings", { method: "PATCH", body: { readIdentityDocuments: next } }),
              next ? "Claude peut lire tes papiers d'identité en PDF." : "Tes papiers d'identité ne partent plus chez Claude.",
            ).then((ok) => {
              if (!ok) e.target.checked = !next;
            });
          }}
        />
        <span>Laisser Claude lire mes papiers d&apos;identité (PDF)</span>
      </label>
      <Feedback error={error} notice={notice} />
    </>
  );
}
