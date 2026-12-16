"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { confetti, pop, prefersReducedMotion } from "../effects";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

const DURATIONS = [15, 25, 50] as const;
const RADIUS = 122;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const clock = (date: Date) => date.toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });

/**
 * Minuteur du mode concentration (maquette du 16 décembre) : un anneau qui se
 * vide, « Terminé », « Pause » et « + 10 min ». Il tourne dans le navigateur
 * seul : rien n'est enregistré tant qu'Alex ne dit pas « Terminé », qui coche
 * la tâche.
 */
export function FocusTimer({ taskId, defaultMinutes }: { taskId: string | null; defaultMinutes: number }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [total, setTotal] = useState(defaultMinutes * 60);
  const [left, setLeft] = useState(defaultMinutes * 60);
  const [running, setRunning] = useState(false);
  const [endsAt, setEndsAt] = useState<string | null>(null);

  // Arrivé à zéro, le minuteur s'arrête de lui-même : « en marche » se déduit, il ne se stocke pas.
  const ticking = running && left > 0;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);

  const start = (seconds = left) => {
    setRunning(true);
    setEndsAt(clock(new Date(Date.now() + seconds * 1000)));
  };
  const pick = (m: number) => {
    setTotal(m * 60);
    setLeft(m * 60);
    setRunning(false);
    setEndsAt(null);
  };
  const addTen = () => {
    setTotal((t) => t + 600);
    setLeft((s) => s + 600);
    if (ticking) setEndsAt(clock(new Date(Date.now() + (left + 600) * 1000)));
  };

  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  const minutes = Math.round(total / 60);

  return (
    <div className="focus-timer">
      <p className="focus-status" aria-live="polite">
        {ticking && endsAt
          ? `En cours · fin prévue à ${endsAt}`
          : left === 0
            ? "Temps écoulé. Une pause de cinq minutes ?"
            : "Prêt à commencer"}
      </p>
      <svg className="focus-ring" viewBox="0 0 280 280" role="img" aria-label={`Il reste ${Math.ceil(left / 60)} minutes sur ${minutes}`}>
        <circle cx="140" cy="140" r={RADIUS} fill="none" stroke="var(--focus-track)" strokeWidth="16" />
        <circle
          cx="140"
          cy="140"
          r={RADIUS}
          fill="none"
          stroke="var(--focus-ring)"
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - left / total)}
          transform="rotate(-90 140 140)"
          className="focus-ring-progress"
        />
        <text x="140" y="148" textAnchor="middle" className="focus-clock">
          {mm}:{ss}
        </text>
        <text x="140" y="182" textAnchor="middle" className="focus-of">
          sur {minutes} minutes
        </text>
      </svg>
      <div className="focus-actions">
        {taskId && (
          <button
            type="button"
            className="btn focus-done"
            disabled={busy}
            onClick={async (event) => {
              const place = event.currentTarget.getBoundingClientRect();
              const ok = await run(() => api(`/api/tasks/${taskId}`, { method: "PATCH", body: { status: "done" } }));
              if (!ok) return;
              // Le temps de voir les confettis avant de revenir à la page Aujourd'hui.
              confetti(place, 24);
              window.setTimeout(() => router.push("/"), prefersReducedMotion() ? 0 : 600);
            }}
          >
            Terminé
          </button>
        )}
        <button
          type="button"
          className="btn focus-ghost"
          onClick={(event) => {
            pop(event.currentTarget);
            if (ticking) setRunning(false);
            else start();
          }}
          disabled={left === 0}
        >
          {ticking ? "Pause" : left === total ? "Commencer" : "Reprendre"}
        </button>
        <button type="button" className="btn focus-ghost" onClick={addTen}>
          + 10 min
        </button>
      </div>
      <div role="group" aria-label="Durée" className="segmented focus-durations">
        {DURATIONS.map((m) => (
          <button key={m} type="button" aria-pressed={total === m * 60} onClick={() => pick(m)}>
            {m} min
          </button>
        ))}
      </div>
      <Feedback error={error} />
    </div>
  );
}
