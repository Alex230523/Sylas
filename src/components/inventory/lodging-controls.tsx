"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

export type LodgingOption = { key: string; label: string };

/** « Rangé dans » : le logement d'un objet ou d'un consommable ; le choix s'enregistre tout de suite. */
export function LodgingSelect({
  itemId,
  name,
  value,
  lodgings,
}: {
  itemId: string;
  name: string;
  value: string | null;
  lodgings: LodgingOption[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <>
      <label className="field">
        <span>
          Rangé dans<span className="sr"> : {name}</span>
        </span>
        <select
          className="select"
          defaultValue={value ?? ""}
          disabled={busy}
          onChange={(e) =>
            void run(() => api("/api/inventaire/logements", { body: { itemId, lodging: e.target.value || null } }), "Logement enregistré.")
          }
        >
          <option value="">Aucun logement</option>
          {lodgings.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <Feedback error={error} notice={notice} />
    </>
  );
}

/** Pour démarrer : tout ce qui ne dit pas où il est se range ici, d'un clic (ce qui est déjà ailleurs ne bouge pas). */
export function LodgingAdopt({ lodging, label, count }: { lodging: string; label: string; count: number }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          window.confirm(`Ranger dans « ${label} » les ${count} objets et consommables qui n'ont pas de logement ?`) &&
          void run(() => api("/api/inventaire/logements/tout", { body: { lodging } }))
        }
      >
        Tout ranger ici ({count})
      </button>
      <Feedback error={error} />
    </>
  );
}
