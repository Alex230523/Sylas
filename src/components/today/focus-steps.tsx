"use client";

import { pop } from "../effects";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

/** Les sous-tâches de la tâche en cours, à cocher sans quitter le mode concentration. */
export function FocusSteps({ steps }: { steps: { id: string; title: string; done: boolean }[] }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <ol className="focus-steps">
        {steps.map((s) => (
          <li key={s.id} data-done={s.done || undefined}>
            <button
              type="button"
              className="focus-step-check"
              aria-pressed={s.done}
              aria-label={s.done ? `Remettre « ${s.title} » à faire` : `Cocher « ${s.title} »`}
              disabled={busy}
              onClick={(event) => {
                if (!s.done) pop(event.currentTarget);
                void run(() => api(`/api/tasks/${s.id}`, { method: "PATCH", body: { status: s.done ? "todo" : "done" } }));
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
