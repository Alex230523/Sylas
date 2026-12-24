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

/**
 * Onglets d'une fenêtre (projet ouvert) : même principe que `Switcher`, avec son propre choix pour pouvoir
 * vivre autour d'un `Switcher` de période. Le choix pose `data-tab` ; un bloc dit dans quels onglets il se
 * montre avec `data-tabs="ensemble finances"`. Tout est déjà rendu par le serveur : changer d'onglet ne
 * recharge rien et ne referme pas une fenêtre ouverte par-dessus une page.
 */
const Tab = createContext<{ tab: string; setTab: (id: string) => void } | null>(null);

export function TabSwitcher({ initial, children }: { initial: string; children: ReactNode }) {
  const [tab, setTab] = useState(initial);
  return (
    <Tab.Provider value={{ tab, setTab }}>
      <div className="tabbed" data-tab={tab}>
        {children}
      </div>
    </Tab.Provider>
  );
}

export function TabButtons({ label, options }: { label: string; options: readonly { id: string; label: string; count?: number }[] }) {
  const ctx = useContext(Tab);
  if (!ctx) return null;
  return (
    <div role="group" aria-label={label} className="tabs tab-buttons">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={ctx.tab === o.id} onClick={() => ctx.setTab(o.id)}>
          {o.label}
          {o.count ? <span className="count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
