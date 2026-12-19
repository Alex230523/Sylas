"use client";

import { useState } from "react";
import { EventCreateForm } from "./event-form";
import { EventWindow, rectOf } from "./event-window";
import type { AnchorRect } from "./layout";

/**
 * « + Nouvel événement » (plan unique 13) : la même fenêtre que pour un
 * rendez-vous, avec le formulaire de création. Tant que le titre est vide, la
 * fenêtre s'appelle « Nouvel événement » ; rien n'est écrit avant
 * « Enregistrer ».
 */
export function NewEventButton({ calendars, defaultDate }: { calendars: { id: string; label: string }[]; defaultDate: string }) {
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const [title, setTitle] = useState("");
  const close = () => {
    setAnchor(null);
    setTitle("");
  };
  return (
    <>
      <button type="button" className="btn small primary" onClick={(event) => setAnchor(rectOf(event.currentTarget))}>
        + Nouvel événement
      </button>
      <EventWindow
        anchor={anchor}
        onClose={close}
        title={title || "Nouvel événement"}
        subtitle="Brouillon : rien n'est enregistré avant « Enregistrer »."
      >
        <EventCreateForm calendars={calendars} defaultDate={defaultDate} onTitleChange={setTitle} onSaved={close} />
      </EventWindow>
    </>
  );
}
