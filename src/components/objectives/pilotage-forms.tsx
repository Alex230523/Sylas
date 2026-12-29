"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Formulaires d'Objectifs › Pilotage (ADR 0078) : poser la prochaine action
 * d'un objectif (une tâche reliée), noter le bilan du mois.
 */
const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;

export function NextActionAdd({ objectiveId, title }: { objectiveId: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label={`Prochaine action : ${title}`}
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() =>
          api("/api/objectifs/prochaine-action", {
            body: { objectiveId, title: text(data.get("title")), dueOn: optional(data.get("dueOn")) },
          }),
        );
        if (ok) form.reset();
      })}
    >
      <label className="field" style={{ flex: "1 1 220px" }}>
        <span>Prochaine action</span>
        <input className="input" name="title" required maxLength={500} />
      </label>
      <label className="field">
        <span>Pour le</span>
        <input className="input" type="date" name="dueOn" />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Poser<span className="sr"> la prochaine action : {title}</span>
      </button>
      <Feedback error={error} />
    </form>
  );
}

export function ReviewForm({ month, label, note }: { month: string; label: string; note: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      style={{ gap: 8 }}
      aria-label={`Bilan de ${label}`}
      onSubmit={submitHandler(async (data) => {
        await run(() => api("/api/objectifs/bilans", { method: "PUT", body: { month, note: optional(data.get("note")) } }), "Bilan noté.");
      })}
    >
      <label className="field">
        <span>Ce que je retiens de {label}</span>
        <textarea className="input" name="note" rows={4} maxLength={5000} defaultValue={note ?? ""} />
      </label>
      <div>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          {note === null ? "Noter le bilan" : "Refaire le bilan"}
        </button>
      </div>
    </form>
  );
}
