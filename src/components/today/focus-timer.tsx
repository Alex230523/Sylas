"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

const DURATIONS = [15, 25, 50] as const;

/**
 * Minuteur du mode concentration. Il tourne dans le navigateur seul : rien
 * n'est enregistré tant qu'Alex ne dit pas « Terminé », qui coche la tâche.
 */
export function FocusTimer({ taskId, defaultMinutes }: { taskId: string | null; defaultMinutes: number }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [minutes, setMinutes] = useState(defaultMinutes);
  const [left, setLeft] = useState(defaultMinutes * 60);
  const [running, setRunning] = useState(false);

  // Arrivé à zéro, le minuteur s'arrête de lui-même : « en marche » se déduit, il ne se stocke pas.
  const ticking = running && left > 0;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);

  const pick = (m: number) => {
    setMinutes(m);
    setLeft(m * 60);
    setRunning(false);
  };
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="stack focus">
      <div role="group" aria-label="Durée" className="segmented">
        {DURATIONS.map((m) => (
          <button key={m} type="button" aria-pressed={minutes === m} onClick={() => pick(m)}>
            {m} min
          </button>
        ))}
      </div>
      <p className="focus-clock mono" aria-live="off">
        {mm}:{ss}
      </p>
      {left === 0 && <p role="status">Temps écoulé. Une pause de cinq minutes ?</p>}
      <div className="cluster">
        <button type="button" className="btn primary" onClick={() => setRunning(!ticking)} disabled={left === 0}>
          {ticking ? "Pause" : left === minutes * 60 ? "Commencer" : "Reprendre"}
        </button>
        <button type="button" className="btn" onClick={() => pick(minutes)}>
          Recommencer
        </button>
        {taskId && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={async () => {
              const ok = await run(() => api(`/api/tasks/${taskId}`, { method: "PATCH", body: { status: "done" } }));
              if (ok) router.push("/");
            }}
          >
            Terminé
          </button>
        )}
        <Link className="btn" href="/">
          Quitter
        </Link>
      </div>
      <Feedback error={error} />
    </div>
  );
}
