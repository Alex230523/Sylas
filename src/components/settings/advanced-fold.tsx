"use client";

import { useState, type ReactNode } from "react";
import { OpenOnHash } from "./open-on-hash";

/**
 * Le volet de l'étage « Avancé ». Son ouverture de départ vient de la page ; ensuite c'est la personne qui décide.
 * Sans cela, un rafraîchissement de la page le refermait sous la main : enregistrer l'application Google repliait
 * l'étage alors qu'il restait Microsoft à saisir.
 */
export function AdvancedFold({ open: initial, title, children }: { open: boolean; title: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <details className="settings-stage settings-advanced" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="settings-stage-title">{title}</summary>
      <div className="g">{children}</div>
      <OpenOnHash />
    </details>
  );
}
