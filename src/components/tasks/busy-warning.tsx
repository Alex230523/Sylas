"use client";

import { useEffect, useState } from "react";
import { isLocalDate, zonedTimeToInstant } from "@/lib/time";
import { formatTime as hhmm } from "../format";
import { api } from "../use-api";

type Busy = { timed: { title: string; start: string; end: string }[]; allDay: string[] };

/**
 * « Tu as déjà… » : dès qu'un jour, une heure et une durée sont choisis, SYLAS
 * regarde l'agenda et prévient si le moment est déjà pris. Un simple
 * avertissement : Alex peut poser la tâche quand même.
 */
export function BusyWarning({ date, time, minutes }: { date: string; time: string; minutes: number }) {
  const [busy, setBusy] = useState<Busy | null>(null);
  const ready = isLocalDate(date) && /^\d{2}:\d{2}$/.test(time) && minutes > 0;
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // Le jour et l'heure saisis sont ceux de Bruxelles, pas ceux de l'appareil.
      const start = zonedTimeToInstant(date, time);
      const end = new Date(start.getTime() + Math.min(minutes, 24 * 60) * 60_000);
      api<Busy>(`/api/agenda/occupation?debut=${encodeURIComponent(start.toISOString())}&fin=${encodeURIComponent(end.toISOString())}`)
        .then((result) => !cancelled && setBusy(result))
        .catch(() => !cancelled && setBusy(null));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ready, date, time, minutes]);
  if (!ready || !busy || (busy.timed.length === 0 && busy.allDay.length === 0)) return null;
  return (
    <p className="alert busy-warning" data-tone="warning" role="status">
      {busy.timed.length > 0 && (
        <>
          Tu as déjà{" "}
          {busy.timed.map((b, i) => (
            <span key={i}>
              {i > 0 ? ", " : ""}« {b.title} » ({hhmm(b.start)}–{hhmm(b.end)})
            </span>
          ))}{" "}
          à ce moment.{" "}
        </>
      )}
      {busy.allDay.length > 0 && <>Ce jour-là : {busy.allDay.map((t) => `« ${t} »`).join(", ")}.</>}
    </p>
  );
}
