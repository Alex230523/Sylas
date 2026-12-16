"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Demander un livre à Alex, ou retirer sa demande (espace « Livres », lot 16). */
export function BorrowButton({ bookId, title, requested }: { bookId: string; title: string; requested: boolean }) {
  const { busy, error, notice, run } = useAction();
  const url = `/api/espaces/livres/${encodeURIComponent(bookId)}/emprunt`;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {requested ? (
        <div className="cluster">
          <span className="tiny mono">Demande envoyée</span>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(url, { method: "DELETE" }), "Demande retirée.")}
          >
            Retirer ma demande<span className="sr"> pour {title}</span>
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(url, { method: "POST" }), "Demande envoyée à Alex.")}
          >
            Demander ce livre<span className="sr"> : {title}</span>
          </button>
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
