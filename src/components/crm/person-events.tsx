"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Nouveau rendez-vous avec … » depuis une fiche contact (plan unique 03) :
 * l'événement est relié à CETTE personne (« Concerne ») et rangé dans la
 * casquette choisie, préremplie d'après son cercle. Aucune invitation ne part :
 * la personne n'est pas ajoutée comme invitée dans Apple Calendar.
 */
export function PersonEventForm({
  personId,
  firstName,
  defaultContext,
  contexts,
  today,
}: {
  personId: string;
  firstName: string;
  defaultContext: string | null;
  contexts: { id: string; label: string }[];
  today: string;
}) {
  const { busy, error, notice, run } = useAction();
  const [round, setRound] = useState(0);
  return (
    <details>
      <summary className="tiny">Nouveau rendez-vous avec {firstName}</summary>
      <form
        key={round}
        className="stack"
        style={{ marginTop: 8 }}
        aria-label={`Nouveau rendez-vous avec ${firstName}`}
        onSubmit={submitHandler(async (data) => {
          const ok = await run(
            () =>
              api("/api/calendar/events", {
                body: {
                  title: String(data.get("title") ?? ""),
                  startDate: String(data.get("date") ?? ""),
                  startTime: String(data.get("time") ?? ""),
                  durationMinutes: 60,
                  contextId: String(data.get("contextId") ?? "") || null,
                  peopleIds: [personId],
                },
              }),
            "Rendez-vous créé, sans invitation envoyée.",
          );
          if (ok) setRound((r) => r + 1);
        })}
      >
        <label className="field">
          <span>Titre</span>
          <input className="input" name="title" required maxLength={500} defaultValue={`Avec ${firstName}`} />
        </label>
        <div className="cluster">
          <label className="field">
            <span>Date</span>
            <input className="input mono" name="date" type="date" required defaultValue={today} />
          </label>
          <label className="field">
            <span>Heure</span>
            <input className="input mono" name="time" type="time" required defaultValue="19:00" />
          </label>
          <label className="field">
            <span>Casquette</span>
            <select className="input select" name="contextId" defaultValue={defaultContext ?? ""}>
              <option value="">Celle du calendrier</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <button type="submit" className="btn small primary" disabled={busy}>
            Créer le rendez-vous
          </button>
        </div>
      </form>
      <Feedback error={error} notice={notice} />
    </details>
  );
}
