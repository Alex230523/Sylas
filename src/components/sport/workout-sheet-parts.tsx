"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { TrekMap } from "./trek-map";

/** Le tracé d'une séance sur le fond de carte local (même carte que les treks, une seule ligne, cadrée dessus). */
export function WorkoutTrackMap({ id, label, coordinates }: { id: string; label: string; coordinates: [number, number][] }) {
  return (
    <TrekMap
      lines={[{ entryId: id, label, coordinates }]}
      nights={[]}
      focus={null}
      onSelect={() => {}}
      fitAll
      compact
      label={`Tracé de ${label}`}
      fallback="Les chiffres de la séance restent ci-dessous."
    />
  );
}

/** Tous les parcours de course sur une carte : survol = la sortie, clic = sa fiche. */
export function RunRoutesMap({ routes }: { routes: { id: string; label: string; coordinates: [number, number][] }[] }) {
  const router = useRouter();
  return (
    <TrekMap
      lines={routes.map((r) => ({ entryId: r.id, label: r.label, coordinates: r.coordinates }))}
      nights={[]}
      focus={null}
      onSelect={(id) => router.push(`/sport/seances/${id}/fiche`)}
      fitAll
      label="Carte de tes parcours de course"
      fallback="La liste des sorties reste dans l'onglet Sorties."
    />
  );
}

/** La note d'une séance, écrite depuis sa fiche : elle reste dans SYLAS. */
export function WorkoutNotes({ id, notes }: { id: string; notes: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      style={{ gap: 8 }}
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api(`/api/sport/seances/${id}`, { method: "PATCH", body: { notes: String(data.get("notes") ?? "") } }),
          "Note enregistrée.",
        );
      })}
    >
      <label className="field">
        <span>Ta note sur cette séance</span>
        <textarea
          className="input"
          name="notes"
          rows={3}
          maxLength={4000}
          defaultValue={notes ?? ""}
          placeholder="Sensations, météo, ce qui a marché ou pas…"
        />
      </label>
      <div className="cluster">
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer la note
        </button>
        <span className="tiny soft">Elle reste dans SYLAS.</span>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
