"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * Le second menu de Messages (MSG5) à côté des conversations. Un bouton le masque complètement et le rouvre.
 *
 * - Sur ordinateur, le choix est mémorisé dans ce navigateur (un navigateur qui refuse le stockage garde le menu
 *   ouvert).
 * - Sur téléphone et tablette (audit du 27/12/2026), le menu est replié d'office : la page s'ouvre sur les
 *   conversations. Il s'ouvre par le bouton et se referme dès qu'une entrée est choisie (l'adresse change). Ce
 *   choix-là n'est pas mémorisé, et ne touche pas celui de l'ordinateur.
 */
const KEY = "sylas.messages.menu";
/** La même limite que la feuille de style : en dessous, le menu passe au-dessus des conversations. */
const NARROW = "(max-width: 1023px)";

function watchNarrow(change: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

export function MessagesLayout({ menu, children }: { menu: ReactNode; children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  // Le serveur ne connaît pas la largeur : il rend la version ordinateur, et la feuille de style cache le menu
  // sur téléphone tant que `data-phone` ne dit pas « ouvert » (aucun éclair du menu avant l'hydratation).
  const narrow = useSyncExternalStore(
    watchNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
  const here = useSearchParams().toString();
  // Ouvert « pour cette adresse » : choisir une entrée change l'adresse et referme le menu.
  const [openFor, setOpenFor] = useState<string | null>(null);
  useEffect(() => {
    try {
      // Lu après l'hydratation : le serveur ne connaît pas ce choix ; un seul rendu de plus, à l'ouverture.
      const saved = window.localStorage.getItem(KEY) === "masque";
      if (saved) queueMicrotask(() => setHidden(true));
    } catch {
      // Stockage refusé : le menu reste ouvert.
    }
  }, []);
  const closed = narrow ? openFor !== here : hidden;
  const toggle = () => {
    if (narrow) {
      setOpenFor(closed ? here : null);
      return;
    }
    const next = !hidden;
    setHidden(next);
    try {
      window.localStorage.setItem(KEY, next ? "masque" : "ouvert");
    } catch {
      // idem
    }
  };
  return (
    <div className="messages-workspace" data-menu={closed ? "masque" : "ouvert"} data-phone={narrow && !closed ? "ouvert" : undefined}>
      <div className="messages-menu-col">
        <button
          type="button"
          className="btn small messages-menu-toggle"
          aria-expanded={!closed}
          aria-controls="menu-messages"
          onClick={toggle}
        >
          {closed ? "Afficher le menu" : "Masquer le menu"}
        </button>
        <div id="menu-messages" hidden={closed}>
          {menu}
        </div>
      </div>
      <div className="messages-main">{children}</div>
    </div>
  );
}
