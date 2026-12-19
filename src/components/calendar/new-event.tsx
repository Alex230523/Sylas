"use client";

import { useState } from "react";
import { EventCreateForm } from "./event-form";
import { EventWindow, rectOf } from "./event-window";
import type { AnchorRect } from "./layout";

type Calendars = { id: string; label: string }[];

/** Ce que le formulaire reçoit d'avance : la date et le créneau (tracé sur la grille, plan unique 14). */
export type DraftSlot = { startDate: string; startTime: string; endDate: string; endTime: string };

/**
 * La fenêtre de création (plan unique 13 et 14) : tant que le titre est vide,
 * elle s'appelle « Nouvel événement » ; rien n'est écrit avant « Enregistrer ».
 */
export function NewEventWindow({
  calendars,
  anchor,
  slot,
  onClose,
}: {
  calendars: Calendars;
  anchor: AnchorRect | null;
  slot: DraftSlot;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const close = () => {
    setTitle("");
    onClose();
  };
  return (
    <EventWindow
      anchor={anchor}
      onClose={close}
      title={title || "Nouvel événement"}
      subtitle="Brouillon : rien n'est enregistré avant « Enregistrer »."
    >
      {/* Remonté à chaque créneau : le formulaire repart des valeurs tracées. */}
      <EventCreateForm
        key={`${slot.startDate}-${slot.startTime}-${slot.endTime}`}
        calendars={calendars}
        defaultDate={slot.startDate}
        defaultStart={slot.startTime}
        defaultEnd={slot.endTime}
        defaultEndDate={slot.endDate === slot.startDate ? "" : slot.endDate}
        onTitleChange={setTitle}
        onSaved={close}
        onCancel={close}
      />
    </EventWindow>
  );
}

/** « + Nouvel événement » dans l'en-tête de l'agenda. */
export function NewEventButton({ calendars, defaultDate }: { calendars: Calendars; defaultDate: string }) {
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  return (
    <>
      <button type="button" className="btn small primary" onClick={(event) => setAnchor(rectOf(event.currentTarget))}>
        + Nouvel événement
      </button>
      <NewEventWindow
        calendars={calendars}
        anchor={anchor}
        slot={{ startDate: defaultDate, startTime: "09:00", endDate: defaultDate, endTime: "10:00" }}
        onClose={() => setAnchor(null)}
      />
    </>
  );
}
