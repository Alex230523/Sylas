"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Une ligne qu'un bouton fait partir (« Traité », « Ignorer », écarter une remarque) disparaît au clic, sans
 * attendre l'écriture puis la relecture de la page (audit de vitesse du 25/12/2026).
 *
 * Le bouton vit dans une ligne rendue par le serveur : il ne peut pas la retirer lui-même. Il la marque
 * `data-leaving` (cachée par globals.css) et retire la marque dès que l'action est finie (`busy` faux : écriture
 * ET page relue). Si le serveur a bien retiré la ligne, elle n'existe plus ; s'il l'a gardée, ou si l'écriture a
 * échoué, elle réapparaît avec son message. Une ligne ne peut donc pas rester cachée à tort.
 */
export function useLeavingRow(busy: boolean) {
  const row = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (busy) return;
    row.current?.removeAttribute("data-leaving");
    row.current = null;
  }, [busy]);
  // Au démontage (la ligne part pour de bon, ou la page change), ne rien laisser de marqué.
  useEffect(() => () => row.current?.removeAttribute("data-leaving"), []);
  return useCallback((from: Element | null) => {
    const target = from?.closest<HTMLElement>("li, tr, [data-row]") ?? null;
    if (!target) return;
    target.setAttribute("data-leaving", "");
    row.current = target;
  }, []);
}
