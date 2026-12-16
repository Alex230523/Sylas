"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Les calendriers qu'Alex partage avec les proches qui ont l'espace
 * « Calendrier » (lot 16). Rien n'est partagé par défaut.
 */
export type SharingRow = { id: string; displayName: string; connectorLabel: string; shared: boolean };

export function SharedCalendars({ calendars }: { calendars: SharingRow[] }) {
  const { busy, error, notice, run } = useAction();
  if (calendars.length === 0) return <p className="soft">Aucun calendrier synchronisé pour l&apos;instant.</p>;
  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      <ul className="list" aria-label="Calendriers">
        {calendars.map((c) => (
          <li key={c.id} className="row" style={{ alignItems: "center" }}>
            <span>
              {c.displayName} <span className="tiny mono muted">· {c.connectorLabel}</span>
            </span>
            <button
              type="button"
              className="btn small"
              aria-pressed={c.shared}
              disabled={busy}
              onClick={() =>
                void run(
                  () => api(`/api/calendars/${c.id}/partage`, { method: "PUT", body: { shared: !c.shared } }),
                  c.shared ? "Calendrier repris." : "Calendrier partagé.",
                )
              }
            >
              {c.shared ? "Partagé" : "Privé"}
              <span className="sr"> : {c.displayName}, partage avec les proches</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
