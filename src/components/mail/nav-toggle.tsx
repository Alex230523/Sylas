"use client";

import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";

/**
 * Le menu des vues de Mails sur téléphone et tablette (audit du 27/12/2026) : replié derrière un bouton qui dit
 * la vue affichée, pour que la page s'ouvre sur les mails et non sur la liste des dossiers. Sur ordinateur, le
 * bouton n'existe pas et le menu reste à gauche (règles de `globals.css`).
 *
 * Le menu se referme quand l'adresse change : on l'a ouvert pour choisir une vue, pas pour le garder.
 */
export function MailNavBody({ current, children }: { current: string; children: ReactNode }) {
  const here = useSearchParams().toString();
  // Ouvert « pour cette adresse » : un changement de vue le referme sans effet ni état de plus.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === here;
  return (
    <>
      <button
        type="button"
        className="btn small mail-nav-toggle"
        aria-expanded={open}
        aria-controls="vues-mails"
        onClick={() => setOpenFor(open ? null : here)}
      >
        <span className="truncate">Vue : {current}</span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      <div id="vues-mails" className="mail-nav-body" data-open={open ? "yes" : "no"}>
        {children}
      </div>
    </>
  );
}
