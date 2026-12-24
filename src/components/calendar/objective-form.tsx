"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * L'objectif d'un rendez-vous (Communication V7, étape 10C) : pour Alex, pour cette date, jamais dans l'invitation. Sans
 * `key` tirée de l'objectif : l'enregistrer recréerait le formulaire au rafraîchissement, et la confirmation avec.
 */
export function ObjectiveForm({
  eventId,
  occurrenceStart,
  objective,
}: {
  eventId: string;
  occurrenceStart: string;
  objective: string | null;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler((data) =>
        run(
          () => api("/api/agenda/preparation", { body: { eventId, occurrenceStart, objective: String(data.get("objective") ?? "") } }),
          "Objectif enregistré.",
        ),
      )}
    >
      <label className="field">
        <span>Ce que tu veux obtenir de ce rendez-vous</span>
        <textarea className="textarea" name="objective" rows={3} maxLength={1000} defaultValue={objective ?? ""} />
      </label>
      <div className="cluster">
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer
        </button>
        <span className="tiny muted">Pour toi seul : l&apos;événement et ses invités ne changent pas.</span>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
