"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Une barre d'onglets qui, sur téléphone, tient sur une seule ligne et défile de côté (audit du 27/12/2026 :
 * les neuf onglets de Voyages prenaient trois lignes avant le titre de la page).
 *
 * Deux choses que le CSS seul ne sait pas faire : amener l'onglet courant dans la partie visible, et dire de
 * quel côté il reste des onglets (`data-more`, que la feuille de style traduit en un fondu sur le bord).
 * Sur ordinateur, la barre ne défile pas : `data-more` vaut « none » et rien ne change.
 */
export function ScrollTabs({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const update = () => {
      const before = bar.scrollLeft > 1;
      const after = bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1;
      bar.dataset.more = before && after ? "both" : before ? "start" : after ? "end" : "none";
    };
    // L'onglet courant au milieu de la barre. On règle le défilement de la barre elle-même : `scrollIntoView`
    // ferait aussi défiler la page.
    const recenter = () => {
      const active = bar.querySelector<HTMLElement>('[aria-current="page"]');
      if (active && bar.scrollWidth > bar.clientWidth) {
        bar.scrollLeft = Math.max(0, active.offsetLeft - bar.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2);
      }
      update();
    };
    recenter();
    bar.addEventListener("scroll", update, { passive: true });
    const resized = new ResizeObserver(update);
    resized.observe(bar);
    // L'onglet courant change sans que la barre soit remontée (navigation dans le même module).
    const changed = new MutationObserver(recenter);
    changed.observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-current"] });
    return () => {
      bar.removeEventListener("scroll", update);
      resized.disconnect();
      changed.disconnect();
    };
  }, []);

  return (
    <nav ref={ref} className={className ? `tabs ${className}` : "tabs"} aria-label={label}>
      {children}
    </nav>
  );
}
