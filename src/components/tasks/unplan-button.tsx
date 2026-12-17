"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Remettre au carnet » (17 décembre) : le même geste que glisser la tâche
 * de la semaine vers le carnet, au clavier et au doigt (WCAG 2.5.7). La
 * tâche perd son jour, quitte sa période de flow, et ses créneaux à venir
 * sont retirés de l'agenda.
 */
export function UnplanButton({ taskId, plannedOn }: { taskId: string; plannedOn: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <p className="tiny soft">
        Prévue le {new Date(`${plannedOn}T12:00:00Z`).toLocaleDateString("fr-BE", { day: "numeric", month: "long", timeZone: "UTC" })}.
      </p>
      <div>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() =>
            void run(
              () => api(`/api/tasks/${taskId}/plan`, { method: "DELETE" }),
              "Remise au carnet : sans jour, et ses créneaux à venir retirés de l'agenda.",
            )
          }
        >
          Remettre au carnet
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
