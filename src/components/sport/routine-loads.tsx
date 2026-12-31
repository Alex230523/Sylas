"use client";

import type { RoutineLoads } from "@/domains/sport/routine-loads";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Prochaine séance » en Salle (31/12/2026, conseiller unique) : une seule charge proposée par exercice, celle
 * de la règle de progression. `comments` : ce que l'IA a dit de l'exercice, s'il y a un conseil — un mot, jamais
 * un second chiffre. Le bouton écrit ces charges dans la séance type.
 */
export function RoutineLoadsBlock({ loads, comments }: { loads: RoutineLoads; comments: Record<string, string> }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      <ul className="list" aria-label={`Charges proposées pour ${loads.routineName}`}>
        {loads.lines.map((l) => (
          <li key={l.exerciseId} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <div className="stack" style={{ gap: 4, flex: "1 1 260px" }}>
              <p style={{ margin: 0 }}>
                <b>{l.name}</b>
              </p>
              <p className="tiny soft" style={{ margin: 0 }}>
                {l.why}
              </p>
              {comments[l.name] && (
                <p className="tiny" style={{ margin: 0 }}>
                  <span className="tag">IA</span> {comments[l.name]}
                </p>
              )}
            </div>
            <span className="mono" data-tone={l.changes ? "warning" : undefined}>
              {l.text}
            </span>
          </li>
        ))}
      </ul>
      {loads.changes > 0 ? (
        <div className="cluster" style={{ alignItems: "center" }}>
          <button
            type="button"
            className="btn small primary"
            disabled={busy}
            onClick={() =>
              run(() => api(`/api/sport/seances-types/${loads.routineId}/charges`, { body: {} }), "Charges écrites dans la séance type.")
            }
          >
            Appliquer {loads.changes > 1 ? `ces ${loads.changes} charges` : "cette charge"}
          </button>
          <span className="tiny soft">Elles s&apos;écrivent dans la séance type : les séances déjà faites ne changent pas.</span>
        </div>
      ) : (
        <p className="tiny soft" style={{ margin: 0 }}>
          Rien à changer : la séance type porte déjà ces charges.
        </p>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
