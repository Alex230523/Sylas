"use client";

import { formatTime } from "../format";
import { api } from "../use-api";

/** Un rendez-vous qui occupe déjà le moment (route d'occupation, plan unique 15). */
export type BusySlot = { title: string; start: string; end: string; key: string; flexible: boolean };

/** « 14:30 » à Bruxelles, quel que soit le fuseau de l'appareil. */
export const hhmm = (iso: string) => formatTime(iso);

/** Ce qui chevauche [start, end[ dans l'agenda, lu sans rien écrire. */
export async function overlapsFor(start: Date, end: Date): Promise<BusySlot[]> {
  const result = await api<{ timed: BusySlot[] }>(
    `/api/agenda/occupation?debut=${encodeURIComponent(start.toISOString())}&fin=${encodeURIComponent(end.toISOString())}`,
  );
  return result.timed;
}

/** « Garder les deux cette fois » : enregistre la paire (le nouveau rendez-vous, et chacun de ceux qu'il chevauche). */
export async function keepBoth(newKey: string, others: readonly { key: string }[]): Promise<void> {
  for (const other of others) await api("/api/agenda/chevauchements", { body: { first: newKey, second: other.key } });
}

/**
 * Au chevauchement (plan unique 15) : trois choix, rien d'écrit avant le
 * premier. « Garder les deux cette fois » ne vaut que pour ces paires-là :
 * un autre rendez-vous posé dessus alertera encore.
 */
export function OverlapPrompt({
  conflicts,
  busy,
  onKeep,
  onMove,
  onCancel,
}: {
  /** Ce qui est chevauché : son titre et ses heures (« 18:00–19:00 »). */
  conflicts: readonly { title: string; when: string }[];
  busy?: boolean;
  onKeep: () => void;
  onMove: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="overlap-prompt" role="group" aria-label="Chevauchement">
      <p>
        Ce créneau chevauche{" "}
        {conflicts.map((c, i) => (
          <span key={`${c.title}-${c.when}`}>
            {i > 0 ? (i === conflicts.length - 1 ? " et " : ", ") : ""}« {c.title} » ({c.when})
          </span>
        ))}
        .
      </p>
      <div className="cluster">
        <button type="button" className="btn small primary" disabled={busy} onClick={onKeep}>
          Garder les deux cette fois
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={onMove}>
          Déplacer
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={onCancel}>
          Annuler
        </button>
      </div>
    </div>
  );
}
