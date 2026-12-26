"use client";

import { pop } from "../effects";
import { api } from "../use-api";
import { useInstant } from "../use-instant";
import { Feedback, useAction } from "../use-action";

/** Les sous-tâches de la tâche en cours, à cocher sans quitter le mode concentration. */
export function FocusSteps({ steps }: { steps: { id: string; title: string; done: boolean }[] }) {
  // `writing` : les étapes se cochent à la suite. La case répond au clic, un échec la remet.
  const { writing: busy, error, run } = useAction();
  const instant = useInstant<boolean>(steps);
  return (
    <>
      <ol className="focus-steps">
        {steps
          .map((step) => ({ ...step, done: instant.value(step.id, step.done) }))
          .map((s) => (
            <li key={s.id} data-done={s.done || undefined}>
              <button
                type="button"
                className="focus-step-check"
                aria-pressed={s.done}
                aria-label={s.done ? `Remettre « ${s.title} » à faire` : `Cocher « ${s.title} »`}
                disabled={busy}
                onClick={(event) => {
                  if (!s.done) pop(event.currentTarget);
                  instant.choose(s.id, !s.done);
                  void run(() => api(`/api/tasks/${s.id}`, { method: "PATCH", body: { status: s.done ? "todo" : "done" } })).then(
                    (ok) => ok || instant.undo(s.id),
                  );
                }}
              >
                <span aria-hidden="true">{s.done ? "✓" : ""}</span>
              </button>
              <span className="focus-step-title">{s.title}</span>
            </li>
          ))}
      </ol>
      <Feedback error={error} />
    </>
  );
}
