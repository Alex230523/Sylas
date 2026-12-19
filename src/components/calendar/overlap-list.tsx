"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { formatDay } from "../format";

/** Une paire qui se chevauche cette semaine, telle que la page la calcule (plan unique 15). */
export type OverlapView = {
  key: string;
  date: string;
  accepted: boolean;
  flexible: boolean;
  a: { title: string; time: string; slot: string; eventId: string };
  b: { title: string; time: string; slot: string; eventId: string };
};

/**
 * Les chevauchements de la semaine, sous la grille (plan unique 15) :
 * « Garder les deux cette fois » ou « Déplacer ». Avec une activité flexible
 * (salle, habitude), un simple avertissement discret. Les paires gardées
 * restent listées à part, avec « Réactiver l'alerte ».
 */
export function OverlapList({
  overlaps,
  onMove,
}: {
  overlaps: OverlapView[];
  onMove: (eventId: string, date: string, button: HTMLElement) => void;
}) {
  const { busy, error, run } = useAction();
  const open = overlaps.filter((o) => !o.accepted);
  const kept = overlaps.filter((o) => o.accepted);
  if (!overlaps.length) return null;
  const label = (o: OverlapView) => `« ${o.a.title} » (${o.a.time}) et « ${o.b.title} » (${o.b.time})`;
  return (
    <section className="overlap-list" aria-label="Chevauchements de la semaine">
      <Feedback error={error} />
      {open.length > 0 && (
        <ul className="list" style={{ gap: 6 }}>
          {open.map((o) => (
            <li key={o.key} className="overlap-item" data-flexible={o.flexible || undefined}>
              <span>
                <span className="tiny mono">{formatDay(o.date)}</span> {label(o)}{" "}
                {o.flexible ? "se chevauchent (activité flexible)." : "se chevauchent."}
              </span>
              <span className="cluster" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api("/api/agenda/chevauchements", { body: { first: o.a.slot, second: o.b.slot } }),
                      "Gardés tous les deux, cette fois.",
                    )
                  }
                >
                  Garder les deux cette fois<span className="sr"> : {label(o)}</span>
                </button>
                <button type="button" className="btn small" onClick={(event) => onMove(o.b.eventId, o.date, event.currentTarget)}>
                  Déplacer<span className="sr"> « {o.b.title} »</span>
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {kept.length > 0 && (
        <details className="overlap-kept">
          <summary className="tiny">Chevauchements gardés · {kept.length}</summary>
          <ul className="list" style={{ gap: 6 }}>
            {kept.map((o) => (
              <li key={o.key} className="overlap-item">
                <span>
                  <span className="tiny mono">{formatDay(o.date)}</span> {label(o)}
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api(`/api/agenda/chevauchements?paire=${encodeURIComponent(o.key)}`, { method: "DELETE" }),
                      "Alerte réactivée.",
                    )
                  }
                >
                  Réactiver l&apos;alerte<span className="sr"> : {label(o)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
