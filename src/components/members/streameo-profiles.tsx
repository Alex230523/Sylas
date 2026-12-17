"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Relier les profils de Streameo aux proches (lot 16) : un proche voit la
 * reprise et l'historique de ses profils seulement.
 */
export type ProfileRow = { id: string; name: string; memberUserId: string | null };

export function StreameoProfiles({ profiles, members }: { profiles: ProfileRow[]; members: { id: string; name: string }[] }) {
  const { busy, error, notice, run } = useAction();
  if (profiles.length === 0) return <p className="soft">Streameo n&apos;a encore envoyé aucun profil.</p>;
  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      <ul className="list" aria-label="Profils Streameo">
        {profiles.map((p) => (
          <li key={p.id} className="row" style={{ alignItems: "center" }}>
            <label htmlFor={`profil-${p.id}`}>{p.name}</label>
            <select
              id={`profil-${p.id}`}
              className="select"
              style={{ maxWidth: 220 }}
              value={p.memberUserId ?? ""}
              disabled={busy}
              onChange={(event) => {
                const userId = event.target.value || null;
                void run(
                  () => api(`/api/streameo/profils/${encodeURIComponent(p.id)}`, { method: "PUT", body: { userId } }),
                  userId ? "Profil relié." : "Profil délié.",
                );
              }}
            >
              <option value="">Personne (privé)</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </div>
  );
}
