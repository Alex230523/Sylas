"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useInstantValue } from "../use-instant";
import { submitHandler } from "../forms";

/**
 * Fiche d'un rendez-vous (plan unique, étape 03) : sa casquette choisie à la
 * main (avec la suggestion des cercles et son motif), et l'habitude qu'il fait.
 * Rien de tout cela ne part vers Apple Calendar.
 */
export function EventContextForm({
  eventId,
  current,
  contexts,
  suggestions,
}: {
  eventId: string;
  current: string | null;
  contexts: { id: string; label: string }[];
  suggestions: { contextId: string; label: string; reason: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  const save = (contextId: string | null) =>
    run(() => api(`/api/calendar/events/${eventId}/casquette`, { method: "PUT", body: { contextId } }), "Casquette enregistrée.");
  return (
    <div className="stack" style={{ gap: 8 }}>
      {suggestions.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <p className="tiny soft" style={{ margin: 0 }}>
            {suggestions.length > 1 ? "Plusieurs cercles conviennent : à toi de choisir." : "Suggestion d'après le carnet :"}
          </p>
          <ul className="list" style={{ gap: 4 }}>
            {suggestions.map((s) => (
              <li key={s.contextId} className="row">
                <span className="tiny">{s.reason}</span>
                <button type="button" className="btn small" disabled={busy} onClick={() => void save(s.contextId)}>
                  Ranger dans {s.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form
        className="cluster"
        onSubmit={submitHandler(async (data) => {
          const value = String(data.get("contextId") ?? "");
          await save(value || null);
        })}
      >
        <label className="field" style={{ minWidth: 200 }}>
          <span>Casquette</span>
          <select className="input select" name="contextId" defaultValue={current ?? ""}>
            <option value="">Sans casquette</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer la casquette
        </button>
      </form>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

export function EventHabitForm({
  eventId,
  linked,
  habits,
  today,
}: {
  eventId: string;
  linked: { id: string; name: string; done: boolean } | null;
  habits: { id: string; name: string }[];
  /** Le jour à cocher, si le rendez-vous a lieu aujourd'hui ; sinon null (on ne coche pas d'avance). */
  today: string | null;
}) {
  const { busy, error, notice, run } = useAction();
  // La coche répond au clic ; le serveur confirme derrière, un échec la remet.
  const [habitDone, showHabitDone] = useInstantValue(linked?.done ?? false, busy);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <form
        className="cluster"
        onSubmit={submitHandler(async (data) => {
          const value = String(data.get("habitId") ?? "");
          await run(
            () => api(`/api/calendar/events/${eventId}/habitude`, { method: "PUT", body: { habitId: value || null } }),
            value ? "Rendez-vous relié à l'habitude." : "Lien retiré.",
          );
        })}
      >
        <label className="field" style={{ minWidth: 200 }}>
          <span>Habitude reliée</span>
          <select className="input select" name="habitId" defaultValue={linked?.id ?? ""}>
            <option value="">Aucune</option>
            {habits.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer l&apos;habitude
        </button>
      </form>
      {linked && today && (
        <div>
          <button
            type="button"
            className="btn small"
            aria-pressed={habitDone}
            disabled={busy}
            onClick={() => {
              showHabitDone(!habitDone);
              void run(() => api(`/api/journal/habitudes/${linked.id}/coche`, { method: "PUT", body: { day: today, done: !habitDone } }));
            }}
          >
            {habitDone ? `Décocher « ${linked.name} » aujourd'hui` : `Cocher « ${linked.name} » aujourd'hui`}
          </button>
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
