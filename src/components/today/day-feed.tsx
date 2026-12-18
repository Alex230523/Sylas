"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { Dialog } from "../dialog";
import { useAction } from "../use-action";
import { api } from "../use-api";

export type FeedEntry = {
  key: string;
  time: string;
  title: string;
  meta: string;
  /** Contexte (casquette) de l'élément, vide s'il n'en a pas. */
  hat: string;
  color: string | null;
  kind: "event" | "task" | "slot";
  past: boolean;
  cancelled: boolean;
  href: string;
  hrefLabel: string;
  details: { label: string; value: string }[];
  taskId?: string;
  /**
   * L'habitude que ce rendez-vous fait, cochable d'ici : reliée sur sa fiche, ou seulement SUGGÉRÉE par son titre
   * (« Méditation » → « Méditation 15 min ») — la fenêtre propose alors de la relier (plan unique 03).
   */
  habit?: { id: string; name: string; done: boolean; day: string; suggested?: boolean };
  /** Le rendez-vous lui-même (pour relier l'habitude suggérée). */
  eventId?: string;
  /** Un rendez-vous de vacances : lecture seule ici, le séjour se gère dans Vacances (plan unique 03). */
  vacationHref?: string;
};

const KIND_LABELS = { event: "Rendez-vous", task: "Tâche", slot: "Prises" } as const;

/**
 * Le fil de la journée : rendez-vous, tâches à heure fixe et prises, dans
 * l'ordre de l'heure. Chaque ligne ouvre une fenêtre de détail (lieu, contexte,
 * durée…) avec le lien vers la fiche complète.
 */
export function DayFeed({ entries, empty }: { entries: FeedEntry[]; empty: string }) {
  const [open, setOpen] = useState<FeedEntry | null>(null);
  const { busy, error, run } = useAction();
  if (entries.length === 0) return <p className="empty">{empty}</p>;
  return (
    <>
      <ol className="feed">
        {entries.map((e) => (
          <li key={e.key} data-hat={e.hat} data-past={e.past || undefined} data-kind={e.kind}>
            <button
              type="button"
              className="feed-row"
              onClick={() => setOpen(e)}
              style={e.color ? ({ "--chip": e.color } as CSSProperties) : undefined}
            >
              <span className="feed-time mono">{e.time}</span>
              <span className="feed-dot" aria-hidden="true" />
              <span className="feed-text">
                <span className="feed-title">{e.cancelled ? <s>{e.title}</s> : e.title}</span>
                {e.meta && <span className="tiny soft">{e.meta}</span>}
                {e.habit && (
                  <span className="tiny soft">
                    {e.habit.suggested ? "Habitude suggérée" : "Habitude"} : {e.habit.name}
                    {e.habit.done ? " · faite ✓" : ""}
                  </span>
                )}
              </span>
              <span className="feed-kind tiny">{KIND_LABELS[e.kind]}</span>
            </button>
          </li>
        ))}
      </ol>
      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open?.title ?? ""}
        subtitle={open ? `${KIND_LABELS[open.kind]} · ${open.time}` : undefined}
        footer={
          open && (
            <>
              <Link className="btn primary" href={open.href}>
                {open.hrefLabel}
              </Link>
              {open.habit && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    const habit = open.habit!;
                    void run(() =>
                      api(`/api/journal/habitudes/${habit.id}/coche`, { method: "PUT", body: { day: habit.day, done: !habit.done } }),
                    ).then((ok) => ok && setOpen(null));
                  }}
                >
                  {open.habit.done ? `Décocher « ${open.habit.name} »` : `Cocher « ${open.habit.name} »`}
                </button>
              )}
              {open.habit?.suggested && open.eventId && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    const habit = open.habit!;
                    void run(() =>
                      api(`/api/calendar/events/${open.eventId}/habitude`, { method: "PUT", body: { habitId: habit.id } }),
                    ).then((ok) => ok && setOpen(null));
                  }}
                >
                  Relier à « {open.habit.name} »
                </button>
              )}
              {open.vacationHref && (
                <Link className="btn" href={open.vacationHref}>
                  Ouvrir dans Vacances
                </Link>
              )}
              {open.taskId && (
                <Link className="btn" href={`/concentration?tache=${open.taskId}`}>
                  En concentration
                </Link>
              )}
            </>
          )
        }
      >
        {error && (
          <p role="alert" className="alert" data-tone="critical">
            {error}
          </p>
        )}
        {open && open.details.length > 0 && (
          <dl className="sheet-facts">
            {open.details.map((d) => (
              <div key={d.label}>
                <dt>{d.label}</dt>
                <dd>{d.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Dialog>
    </>
  );
}
