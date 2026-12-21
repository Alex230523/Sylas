"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * Le second menu de Messages (MSG5) à côté des conversations. Un bouton le masque complètement et le rouvre ; le
 * choix est mémorisé dans ce navigateur (un navigateur qui refuse le stockage garde le menu ouvert).
 */
const KEY = "sylas.messages.menu";

export function MessagesLayout({ menu, children }: { menu: ReactNode; children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      // Lu après l'hydratation : le serveur ne connaît pas ce choix ; un seul rendu de plus, à l'ouverture.
      const saved = window.localStorage.getItem(KEY) === "masque";
      if (saved) queueMicrotask(() => setHidden(true));
    } catch {
      // Stockage refusé : le menu reste ouvert.
    }
  }, []);
  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    try {
      window.localStorage.setItem(KEY, next ? "masque" : "ouvert");
    } catch {
      // idem
    }
  };
  return (
    <div className="messages-workspace" data-menu={hidden ? "masque" : "ouvert"}>
      <div className="messages-menu-col">
        <button
          type="button"
          className="btn small messages-menu-toggle"
          aria-expanded={!hidden}
          aria-controls="menu-messages"
          onClick={toggle}
        >
          {hidden ? "Afficher le menu" : "Masquer le menu"}
        </button>
        <div id="menu-messages" hidden={hidden}>
          {menu}
        </div>
      </div>
      <div className="messages-main">{children}</div>
    </div>
  );
}
