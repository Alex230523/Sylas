"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * Choix d'une vue sans quitter la fenêtre (lot 14B) : 7 jours / 1 mois / 1 an,
 * 14 jours / mois / année. Toutes les vues sont rendues par le serveur ; le
 * choix pose `data-choice` et la feuille de style montre les `data-when`
 * correspondants. Changer l'adresse d'une fenêtre ouverte par-dessus une page
 * la refermait : rien n'est donc rechargé ici.
 */
const Choice = createContext<{ choice: string; setChoice: (id: string) => void } | null>(null);

export function Switcher({ initial, children }: { initial: string; children: ReactNode }) {
  const [choice, setChoice] = useState(initial);
  return (
    <Choice.Provider value={{ choice, setChoice }}>
      <div className="switcher" data-choice={choice}>
        {children}
      </div>
    </Choice.Provider>
  );
}

export function SwitchButtons({ label, options }: { label: string; options: readonly { id: string; label: string }[] }) {
  const ctx = useContext(Choice);
  if (!ctx) return null;
  return (
    <div role="group" aria-label={label} className="segmented">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={ctx.choice === o.id} onClick={() => ctx.setChoice(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
