"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Veille légale (ADR 0084) : noter soi-même le contrôle de janvier, quand il n'a pas été fait par un agent.
 * Sans ce bouton, un contrôle fait à la main laissait partir les deux rappels.
 */
export function LegalReviewButton({ year }: { year: number }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api("/api/veille-legale", { body: { year } }), `Contrôle de ${year} noté.`)}
        >
          J&apos;ai fait le contrôle de {year}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
