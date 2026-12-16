"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Cocher une ligne de la checklist d'un voyage partagé (espace « Vacances », lot 16). */
export function ToggleTripItem({ tripId, taskId, title, done }: { tripId: string; taskId: string; title: string; done: boolean }) {
  const { busy, error, run } = useAction();
  return (
    <span className="stack" style={{ gap: 2 }}>
      <label className="cluster" style={{ gap: 8 }}>
        <input
          type="checkbox"
          // Non contrôlée : la case suit le clic tout de suite ; l'écran rafraîchi la recale (clé de la ligne).
          defaultChecked={done}
          disabled={busy}
          onChange={(event) => {
            const next = event.target.checked;
            void run(() => api(`/api/espaces/vacances/${tripId}/checklist/${taskId}`, { method: "PATCH", body: { done: next } }));
          }}
        />
        <span>{title}</span>
      </label>
      <Feedback error={error} />
    </span>
  );
}

/** Ajouter une chose à préparer ; elle arrive aussi dans les tâches d'Alex. */
export function AddTripItem({ tripId }: { tripId: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      style={{ marginTop: 10 }}
      aria-label="Ajouter une chose à préparer"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () => api(`/api/espaces/vacances/${tripId}/checklist`, { body: { title: String(data.get("title") ?? "") } }),
          "Ajouté.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field" style={{ flex: "1 1 220px" }}>
        <span>À préparer</span>
        <input className="input" name="title" required maxLength={200} />
      </label>
      <button type="submit" className="btn" disabled={busy}>
        Ajouter
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
