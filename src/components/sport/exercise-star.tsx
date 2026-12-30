"use client";

import { useState } from "react";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * L'étoile d'un exercice (30/12/2026) : pleine pour un exercice qu'Alex connaît, vide sinon. Un clic la
 * pose, un autre la retire. L'état change tout de suite à l'écran ; le serveur confirme derrière, et un
 * refus la remet comme elle était.
 */
export function ExerciseStar({ id, label, starred }: { id: string; label: string; starred: boolean }) {
  const { error, run } = useAction();
  // Ce qu'Alex vient de choisir, tant que la page n'a pas relu la base.
  const [chosen, setChosen] = useState<{ from: boolean; value: boolean } | null>(null);
  const on = chosen && chosen.from === starred ? chosen.value : starred;
  return (
    <>
      <button
        type="button"
        className="star-btn"
        aria-pressed={on}
        onClick={() => {
          const next = !on;
          setChosen({ from: starred, value: next });
          void run(async () => {
            try {
              await api(`/api/sport/exercices/${id}/etoile`, { method: "PUT", body: { starred: next } });
            } catch (failure) {
              setChosen(null);
              throw failure;
            }
          });
        }}
      >
        <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
          <path d="M10 2.6l2.3 4.7 5.2.8-3.8 3.6.9 5.2L10 14.4l-4.6 2.5.9-5.2L2.5 8.1l5.2-.8z" />
        </svg>
        <span className="sr">
          {on ? "Retirer l'étoile de" : "Mettre une étoile à"} {label}
        </span>
      </button>
      <Feedback error={error} />
    </>
  );
}
