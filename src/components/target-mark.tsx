"use client";

import { useEffect } from "react";

/**
 * Plan unique 17 : l'élément visé par l'ancre de l'adresse (#trophee-…,
 * #billet-…, #ligne-…) est marqué `data-target`, ramené au centre et reçoit le
 * focus. `:target` seul ne suffit pas : une navigation dans l'application
 * passe par `history.pushState`, qui ne le met pas à jour — la seconde
 * ouverture depuis Aujourd'hui, sans rechargement, n'encadrait rien.
 */
export function TargetMark() {
  useEffect(() => {
    const mark = () => {
      for (const el of document.querySelectorAll("[data-target]")) el.removeAttribute("data-target");
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      if (!el) return;
      el.setAttribute("data-target", "");
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.scrollIntoView({ block: "center" });
      el.focus({ preventScroll: true });
    };
    mark();
    window.addEventListener("hashchange", mark);
    return () => window.removeEventListener("hashchange", mark);
  }, []);
  return null;
}
