"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatClock, remainingAt, type FocusClock } from "@/lib/focus";
import { confetti, pop, prefersReducedMotion } from "../effects";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

const DURATIONS = [15, 25, 50] as const;
const RADIUS = 122;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const clock = (date: Date) => date.toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });

type Session = FocusClock & { id: string };

/**
 * Minuteur du mode concentration (lot 14B ; plan unique 24, maquette M5) : un anneau qui se vide,
 * « Terminé », « Pause » et « + 10 min ». Le temps restant se calcule à chaque affichage depuis
 * l'échéance enregistrée par le serveur (corrigée de l'écart d'horloge du navigateur) : un onglet en
 * arrière-plan, la veille ou un rechargement ne le faussent pas. Arrivé à zéro, rien n'est coché ni
 * clos : seul « Terminé » coche la tâche, et la fin n'est enregistrée qu'une fois.
 */
export function FocusTimer({
  taskId,
  defaultMinutes,
  session,
  serverNow,
}: {
  taskId: string | null;
  defaultMinutes: number;
  session: Session | null;
  serverNow: string;
}) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  // L'écart entre l'horloge du serveur et celle de l'appareil, mesuré une fois au rendu.
  const [skew] = useState(() => Date.parse(serverNow) - Date.now());
  const [now, setNow] = useState(() => Date.now() + skew);
  const [current, setCurrent] = useState<Session | null>(session);
  const [chosen, setChosen] = useState(defaultMinutes);
  const [ending, setEnding] = useState(false);

  const view: FocusClock = current ?? { endsAt: null, remainingSeconds: chosen * 60, plannedSeconds: chosen * 60 };
  const left = remainingAt(view, now);
  const running = Boolean(current?.endsAt);
  const ticking = running && left > 0;

  useEffect(() => {
    const tick = () => setNow(Date.now() + skew);
    // Au retour d'un onglet caché, de la veille ou du cache du navigateur : recalculer tout de suite.
    const wake = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", tick);
    window.addEventListener("pageshow", tick);
    const timer = ticking ? window.setInterval(tick, 1000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", tick);
      window.removeEventListener("pageshow", tick);
      if (timer) window.clearInterval(timer);
    };
  }, [ticking, skew]);

  const call = (work: () => Promise<{ session: Session }>) =>
    run(async () => {
      const result = await work();
      setCurrent(result.session);
      setNow(Date.now() + skew);
    });
  const start = () => call(() => api("/api/concentration", { body: { taskId, minutes: chosen } }));
  const change = (what: "pause" | "resume" | "extend") =>
    call(() => api(`/api/concentration/${current!.id}`, { method: "PATCH", body: { change: what } }));
  const finish = async (outcome: "done" | "stopped", place: DOMRect) => {
    if (ending) return;
    setEnding(true);
    const ok = await run(async () => {
      if (current) await api(`/api/concentration/${current.id}/fin`, { body: { outcome } });
      // Sans séance commencée, « Terminé » coche simplement la tâche, comme avant.
      else if (taskId) await api(`/api/tasks/${taskId}`, { method: "PATCH", body: { status: "done" } });
    });
    if (!ok) {
      setEnding(false);
      return;
    }
    if (outcome === "stopped") {
      setCurrent(null);
      setEnding(false);
      return;
    }
    // Le temps de voir les confettis avant de revenir à la page Aujourd'hui.
    confetti(place, 24);
    window.setTimeout(() => router.push("/"), prefersReducedMotion() ? 0 : 600);
  };

  const minutes = Math.round(view.plannedSeconds / 60);
  const status = !current
    ? "Prêt à commencer"
    : left === 0
      ? "Temps écoulé. Rien n'est coché : « Terminé » si c'est fait, sinon « + 10 min »."
      : running
        ? `En cours · fin prévue à ${clock(new Date(current.endsAt!))}`
        : `En pause · il reste ${Math.ceil(left / 60)} min`;

  return (
    <div className="focus-timer">
      <p className="focus-status" aria-live="polite">
        {status}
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
          strokeDashoffset={CIRCUMFERENCE * (1 - left / view.plannedSeconds)}
          transform="rotate(-90 140 140)"
          className="focus-ring-progress"
        />
        <text x="140" y="148" textAnchor="middle" className="focus-clock">
          {formatClock(left)}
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
            disabled={busy || ending}
            onClick={(event) => void finish("done", event.currentTarget.getBoundingClientRect())}
          >
            Terminé
          </button>
        )}
        {!current ? (
          <button
            type="button"
            className="btn focus-ghost"
            disabled={busy}
            onClick={(event) => {
              pop(event.currentTarget);
              void start();
            }}
          >
            Commencer
          </button>
        ) : (
          left > 0 && (
            <button
              type="button"
              className="btn focus-ghost"
              disabled={busy || ending}
              onClick={(event) => {
                pop(event.currentTarget);
                void change(running ? "pause" : "resume");
              }}
            >
              {running ? "Pause" : "Reprendre"}
            </button>
          )
        )}
        <button
          type="button"
          className="btn focus-ghost"
          disabled={busy || ending}
          onClick={() => (current ? void change("extend") : setChosen((m) => Math.min(360, m + 10)))}
        >
          + 10 min
        </button>
      </div>
      {current ? (
        <button
          type="button"
          className="btn small focus-ghost focus-stop"
          disabled={busy || ending}
          onClick={(event) => void finish("stopped", event.currentTarget.getBoundingClientRect())}
        >
          Arrêter la séance
        </button>
      ) : (
        <div role="group" aria-label="Durée" className="segmented focus-durations">
          {DURATIONS.map((m) => (
            <button key={m} type="button" aria-pressed={chosen === m} onClick={() => setChosen(m)}>
              {m} min
            </button>
          ))}
        </div>
      )}
      <Feedback error={error} />
    </div>
  );
}
