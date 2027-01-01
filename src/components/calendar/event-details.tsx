"use client";

import Link from "@/components/link";
import { useEffect, useState } from "react";
import { EventEditor } from "./event-form";
import { NatureSwitch, type Nature } from "./nature-switch";
import { api, ApiError } from "../use-api";

type Loaded = {
  id: string;
  title: string;
  notes: string | null;
  location: string | null;
  allDay: boolean;
  recurring: boolean;
  writable: boolean;
  cancelled: boolean;
  calendarName: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
};

/**
 * Le contenu de la fenêtre d'un événement (plan unique 13) : ses détails
 * complets, puis le formulaire de modification habituel (le même que sur la
 * fiche), ou « lecture seule ». La fiche entière reste à un lien.
 */
export function EventDetails({
  eventId,
  occurrence,
  onDone,
}: {
  eventId: string;
  /** Pour une date d'une série : son début (ISO) et son libellé, proposés à la suppression. */
  occurrence: { start: string; label: string } | null;
  onDone: () => void;
}) {
  const [state, setState] = useState<{ id: string; event: Loaded; nature: Nature } | { id: string; error: string } | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ event: Loaded; nature: Nature }>(`/api/calendar/events/${eventId}`)
      .then((r) => alive && setState({ id: eventId, event: r.event, nature: r.nature }))
      .catch((e: unknown) => alive && setState({ id: eventId, error: e instanceof ApiError ? e.message : "Chargement impossible." }));
    return () => {
      alive = false;
    };
  }, [eventId]);

  const href = occurrence
    ? `/agenda/evenements/${eventId}?occurrence=${encodeURIComponent(occurrence.start)}`
    : `/agenda/evenements/${eventId}`;
  const current = state?.id === eventId ? state : null;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {!current ? (
        <p className="tiny soft" role="status">
          Chargement…
        </p>
      ) : "error" in current ? (
        <p className="alert" role="alert" data-tone="critical">
          {current.error}
        </p>
      ) : (
        <>
          {current.event.notes && <p className="event-notes">{current.event.notes}</p>}
          <EventEditor
            event={current.event}
            occurrences={occurrence ? [occurrence] : []}
            selected={occurrence?.start ?? null}
            onDeleted={onDone}
          />
          <NatureSwitch eventId={eventId} nature={current.nature} onDone={onDone} />
        </>
      )}
      <p className="tiny">
        <Link href={href}>Ouvrir la fiche complète</Link>
      </p>
    </div>
  );
}
