"use client";

import { useState } from "react";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

/** Infos → Projets (V7 MSG5, étape 15A) : les projets secondaires, pour la conversation entière. */
export function ThreadProjects({
  threadId,
  main,
  others,
  projects,
}: {
  threadId: string;
  /** Le projet ou contexte principal, choisi dans « Contact, contexte et échéance ». */
  main: { id: string; label: string } | null;
  others: string[];
  projects: { id: string; label: string }[];
}) {
  const [chosen, setChosen] = useState(() => new Set(others));
  const { busy, error, notice, run } = useAction();
  if (!main)
    return <p className="muted">Choisis d&apos;abord le projet principal, sous la conversation : « Contact, contexte et échéance ».</p>;
  const choices = projects.filter((p) => p.id !== main.id);
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void run(
          () =>
            api("/api/messages/fils/projets", { body: { threadId, projectIds: choices.map((p) => p.id).filter((id) => chosen.has(id)) } }),
          "Projets enregistrés.",
        );
      }}
    >
      <p>
        Principal : <strong>{main.label}</strong>
      </p>
      <p className="tiny muted">
        La conversation apparaît aussi dans les projets cochés. Seul le principal décide des alertes et du rangement des pièces.
      </p>
      <fieldset className="category-section">
        <legend className="tiny">Aussi pour</legend>
        <div className="cluster">
          {choices.map((p) => (
            <label key={p.id} className="category-choice">
              <input
                type="checkbox"
                checked={chosen.has(p.id)}
                onChange={(e) => {
                  const next = new Set(chosen);
                  if (e.target.checked) next.add(p.id);
                  else next.delete(p.id);
                  setChosen(next);
                }}
              />
              {p.label}
            </label>
          ))}
        </div>
        {choices.length === 0 && <p className="tiny muted">Aucun autre projet.</p>}
      </fieldset>
      <div>
        <button type="submit" className="btn small primary" disabled={busy}>
          Enregistrer les projets
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
