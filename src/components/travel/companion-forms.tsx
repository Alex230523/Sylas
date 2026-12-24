"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Accompagnants d'un voyage (atlas, fonction D) : c'est Alex qui les note,
 * pour tout le voyage ou pour une étape. Rien n'est envoyé à la personne.
 */
export function CompanionForm({
  tripId,
  people,
  stops,
}: {
  tripId: string;
  people: { id: string; name: string }[];
  stops: { id: string; name: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const done = await run(
          () =>
            api(`/api/voyages/${tripId}/compagnons`, {
              body: { personId: String(data.get("personId") ?? ""), stopId: String(data.get("stopId") ?? "") || null },
            }),
          "Accompagnant noté.",
        );
        if (done) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Personne du carnet</span>
          <select className="select" name="personId" required defaultValue="">
            <option value="" disabled>
              Choisir…
            </option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Présente pour</span>
          <select className="select" name="stopId" defaultValue="">
            <option value="">Tout le voyage</option>
            {stops.map((stop) => (
              <option key={stop.id} value={stop.id}>
                L&apos;étape {stop.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small primary" disabled={busy}>
          Noter l&apos;accompagnant
        </button>
      </div>
    </form>
  );
}

export function RemoveCompanion({ tripId, id, name }: { tripId: string; id: string; name: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/voyages/${tripId}/compagnons/${id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> {name}</span>
      </button>
      {error && (
        <span role="alert" className="tiny">
          {error}
        </span>
      )}
    </>
  );
}
