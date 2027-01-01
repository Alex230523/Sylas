"use client";

import { useEffect } from "react";

/**
 * Déplie l'étage « Avancé » qui contient le panneau visé par l'adresse (`/reglages/mails#anciens`), au chargement et
 * quand l'ancre change. Certains navigateurs le font d'eux-mêmes, pas tous : un lien venu d'Aujourd'hui ne doit pas
 * arriver sur un étage fermé.
 */
export function OpenOnHash() {
  useEffect(() => {
    const reveal = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const fold = document.getElementById(id)?.closest("details");
      if (!fold || fold.open) return;
      fold.open = true;
      document.getElementById(id)?.scrollIntoView({ block: "start" });
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return null;
}
