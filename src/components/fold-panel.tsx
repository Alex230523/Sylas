"use client";

import { useState, type ReactNode } from "react";

/**
 * Un panneau repliable (plan unique 09 : prochains trains, prises du jour) :
 * le titre reste visible, le contenu se déplie au clic ou au clavier. Comme
 * `Disclosure`, `defaultOpen` ne compte qu'au premier affichage : un
 * rafraîchissement après un enregistrement ne referme pas ce qu'Alex a ouvert.
 * `aside` (un compteur) est dans le résumé ; un lien va dans le contenu, car
 * le résumé est lui-même un bouton.
 */
export function FoldPanel({
  id,
  title,
  aside,
  defaultOpen,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="panel s12 fold" aria-labelledby={`t-${id}`} id={id}>
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="fold-summary">
          <h2 id={`t-${id}`} className="lbl">
            <span>{title}</span>
            {aside !== undefined && <span>{aside}</span>}
          </h2>
        </summary>
        <div className="fold-body">{children}</div>
      </details>
    </section>
  );
}
