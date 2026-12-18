"use client";

import { useState } from "react";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Le tri d'un article commandé sur Amazon (lot 20) : l'ajouter à
 * l'inventaire (un objet avec sa garantie légale) ou l'ignorer.
 */
export function AmazonLineActions({ id, name }: { id: string; name: string }) {
  const { busy, error, run } = useAction();
  // L'article quitte la liste au rafraîchissement ; l'objet se complète ensuite dans l'Inventaire.
  const act = (action: "inventaire" | "ignorer") =>
    run(() => api(`/api/imports/amazon/${encodeURIComponent(id)}?action=${action}`, { body: {} }));
  return (
    <span className="cluster" style={{ gap: 4 }}>
      <button type="button" className="btn small primary" disabled={busy} onClick={() => void act("inventaire")}>
        + Inventaire<span className="sr"> : {name}</span>
      </button>
      <button type="button" className="btn small" disabled={busy} onClick={() => void act("ignorer")}>
        Ignorer<span className="sr"> : {name}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** « Tout ignorer » demande une confirmation : un export peut compter des centaines d'articles. */
export function AmazonIgnoreAll({ total }: { total: number }) {
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="btn small" onClick={() => setAsking(true)}>
        {total === 1 ? "Ignorer l'article restant" : `Ignorer les ${total} articles restants`}
      </button>
    );
  }
  return (
    <span className="cluster" style={{ gap: 4 }}>
      <span className="tiny">
        {total === 1 ? "Ranger cet article sans l'ajouter ?" : `Ranger les ${total} articles sans les ajouter ?`}
      </span>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => void run(() => api("/api/imports/amazon/ignorer-tout", { body: {} })).then((ok) => ok && setAsking(false))}
      >
        Oui, tout ignorer
      </button>
      <button type="button" className="btn small" disabled={busy} onClick={() => setAsking(false)}>
        Annuler
      </button>
      <Feedback error={error} />
    </span>
  );
}
