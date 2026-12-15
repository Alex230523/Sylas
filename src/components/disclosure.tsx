"use client";

import { useState, type CSSProperties, type ReactNode } from "react";

/**
 * Un <details> dont l'ouverture appartient à la personne qui lit : `defaultOpen`
 * ne compte qu'au premier affichage. Un `<details open={…}>` rendu par le
 * serveur se refermait au rafraîchissement qui suit un enregistrement (le
 * formulaire n'étant plus « le premier »), et emportait avec lui le message
 * de confirmation.
 */
export function Disclosure({
  defaultOpen,
  summary,
  children,
  style,
}: {
  defaultOpen: boolean;
  summary: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} style={style}>
      {summary}
      {children}
    </details>
  );
}
