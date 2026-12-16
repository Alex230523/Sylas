"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Partager un voyage avec des proches (espace « Vacances », lot 16) : ils en
 * voient l'itinéraire, la checklist et les photos ; jamais le budget ni le carnet.
 */
export type TripRow = { id: string; title: string; when: string; memberIds: string[] };

export function TripSharing({ trips, members }: { trips: TripRow[]; members: { id: string; name: string }[] }) {
  const { busy, error, notice, run } = useAction();
  if (trips.length === 0) return <p className="soft">Aucun voyage à venir.</p>;
  if (members.length === 0) return <p className="soft">Invite d&apos;abord un proche.</p>;
  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      <ul className="list" aria-label="Voyages">
        {trips.map((t) => (
          <li key={t.id}>
            <form
              className="stack"
              style={{ gap: 6 }}
              aria-label={`Partage du voyage ${t.title}`}
              onSubmit={submitHandler((data) =>
                run(
                  () => api(`/api/voyages/${t.id}/proches`, { method: "PUT", body: { userIds: data.getAll("userIds").map(String) } }),
                  "Partage enregistré.",
                ),
              )}
            >
              <span>
                <strong>{t.title}</strong> <span className="tiny soft">· {t.when}</span>
              </span>
              <div className="cluster">
                {members.map((m) => (
                  <label key={m.id} className="cluster" style={{ gap: 6 }}>
                    <input type="checkbox" name="userIds" value={m.id} defaultChecked={t.memberIds.includes(m.id)} />
                    {m.name}
                  </label>
                ))}
                <button type="submit" className="btn small" disabled={busy}>
                  Enregistrer<span className="sr"> le partage de {t.title}</span>
                </button>
              </div>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
