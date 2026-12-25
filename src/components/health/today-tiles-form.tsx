"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Les mesures montrées dans « Santé générale » sur Aujourd'hui : Alex en coche
 * une à six. Au-delà de six, les cases non cochées se grisent (grille 3 × 2).
 */
export function TodayTilesForm({
  options,
  selected,
  max,
}: {
  options: { kind: string; label: string }[];
  selected: string[];
  max: number;
}) {
  const { busy, error, notice, run } = useAction();
  const [chosen, setChosen] = useState<string[]>(selected);
  const toggle = (kind: string, on: boolean) => setChosen((now) => (on ? [...now, kind] : now.filter((k) => k !== kind)));
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async () => {
        await run(() => api("/api/medical/today-tiles", { method: "PUT", body: { kinds: chosen } }), "Tuiles d'Aujourd'hui enregistrées.");
      })}
    >
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="tiny soft">
          Mesures montrées sur Aujourd&apos;hui ({chosen.length} sur {max} au plus)
        </legend>
        {options.map((o) => {
          const checked = chosen.includes(o.kind);
          return (
            <label key={o.kind} className="cluster">
              <input
                type="checkbox"
                name="kinds"
                value={o.kind}
                checked={checked}
                disabled={!checked && chosen.length >= max}
                onChange={(e) => toggle(o.kind, e.target.checked)}
              />
              <span>{o.label}</span>
            </label>
          );
        })}
      </fieldset>
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" className="btn small" disabled={busy || chosen.length === 0}>
          Enregistrer les tuiles
        </button>
      </div>
    </form>
  );
}
