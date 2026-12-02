"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Actions du méga hub : « Fermer dans l'app » (la validation d'Alex, envoyée
 * à l'application avec une clé d'idempotence) et suivi d'une demande venue
 * d'un mail.
 */
export function CloseInApp({ id, title, app, pending }: { id: string; title: string; app: string; pending: boolean }) {
  const { busy, error, notice, run } = useAction();
  if (pending) return <span className="mono tiny muted">Fermeture en cours…</span>;
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => {
          if (window.confirm(`Fermer « ${title} » dans ${app} ?`)) {
            void run(() => api(`/api/hub/tasks/${id}/close`, { body: {} }), "Fermeture envoyée à l'application.");
          }
        }}
      >
        Fermer dans l&apos;app<span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </span>
  );
}

export function RequestStatus({ id, status, title }: { id: string; status: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <label className="sr" htmlFor={`demande-${id}`}>
        Suivi de la demande {title}
      </label>
      <select
        id={`demande-${id}`}
        className="select"
        style={{ width: "auto", minHeight: 36 }}
        defaultValue={status}
        disabled={busy}
        onChange={(e) => void run(() => api(`/api/hub/requests/${id}`, { method: "PATCH", body: { status: e.target.value } }))}
      >
        <option value="new">Nouvelle</option>
        <option value="open">Ouverte</option>
        <option value="waiting">En attente</option>
        <option value="closed">Fermée</option>
      </select>
      {error && (
        <span role="alert" className="tiny">
          {error}
        </span>
      )}
    </span>
  );
}
