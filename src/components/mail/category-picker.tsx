"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { useAction, Feedback } from "../use-action";
import { api } from "../use-api";

/**
 * Classer un mail dans les 22 catégories (V7 M5), à la main. Ce sont des vues : rien ne bouge chez le
 * fournisseur. Le choix d'Alex prime sur le tri : une catégorie décochée ne revient pas d'elle-même.
 */
export function CategoryPicker({
  mailId,
  sections,
  current,
}: {
  mailId: string;
  sections: { id: string; label: string; categories: { id: string; label: string }[] }[];
  current: string[];
}) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(current));
  const { busy, error, notice, run } = useAction();
  return (
    <details className="category-picker">
      <summary>Catégories{current.length ? ` (${current.length})` : ""}</summary>
      <form
        className="stack"
        onSubmit={submitHandler(() =>
          run(() => api(`/api/mails/${mailId}/categories`, { body: { categoryIds: [...chosen] } }), "Catégories enregistrées."),
        )}
      >
        {sections.map((section) => (
          <fieldset key={section.id} className="category-section">
            <legend className="tiny">{section.label}</legend>
            <div className="cluster">
              {section.categories.map((c) => (
                <label key={c.id} className="category-choice">
                  <input
                    type="checkbox"
                    checked={chosen.has(c.id)}
                    onChange={(event) =>
                      setChosen((prev) => {
                        const next = new Set(prev);
                        if (event.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        return next;
                      })
                    }
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="cluster">
          <button type="submit" className="btn small primary" disabled={busy}>
            Enregistrer les catégories
          </button>
          <Feedback error={error} notice={notice} />
        </div>
      </form>
    </details>
  );
}
