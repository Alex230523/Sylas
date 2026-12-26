"use client";

import { useState } from "react";

/**
 * Réponse immédiate d'une case à cocher (audit de vitesse du 25/12/2026).
 *
 * Une action attend deux allers-retours avant de se voir : l'écriture, puis la relecture de la page. Sur un
 * téléphone, cocher une tâche mettait une seconde à s'afficher. Ici, la valeur choisie s'affiche tout de suite ;
 * le serveur confirme derrière, et un échec la retire (l'erreur s'affiche comme avant).
 *
 * `basis` est la liste reçue du serveur : une valeur immédiate ne vaut que pour CETTE liste. Dès que la page relue
 * en apporte une nouvelle, c'est elle qui fait foi — une valeur immédiate ne peut donc pas rester affichée à tort.
 */
export type InstantState<V> = { basis: unknown; values: Record<string, V> };

export const instantValues = <V>(state: InstantState<V>, basis: unknown): Record<string, V> => (state.basis === basis ? state.values : {});

export const instantSet = <V>(state: InstantState<V>, basis: unknown, id: string, value: V): InstantState<V> => ({
  basis,
  values: { ...instantValues(state, basis), [id]: value },
});

export const instantDrop = <V>(state: InstantState<V>, id: string): InstantState<V> => {
  if (!(id in state.values)) return state;
  const values = { ...state.values };
  delete values[id];
  return { basis: state.basis, values };
};

export function useInstant<V>(basis: unknown) {
  const [state, setState] = useState<InstantState<V>>({ basis, values: {} });
  const values = instantValues(state, basis);
  return {
    /** Les valeurs choisies, par identifiant (stable tant que rien ne change). */
    values,
    /** La valeur à afficher : celle qu'on vient de choisir, sinon celle du serveur. */
    value: (id: string, real: V): V => (id in values ? (values[id] as V) : real),
    choose: (id: string, value: V) => setState((s) => instantSet(s, basis, id, value)),
    /** Toutes les valeurs choisies (pour des lignes provisoires, par exemple). */
    all: (): V[] => Object.values(values),
    /** Après un échec : on revient à la valeur du serveur. */
    undo: (id: string) => setState((s) => instantDrop(s, id)),
  };
}

/**
 * La même chose pour une valeur seule (une étoile, un statut) : la valeur choisie s'affiche tant que l'action est
 * en cours (`busy` de useAction : écriture ET page relue). Dès qu'elle est finie, c'est la valeur du serveur qui
 * s'affiche — la nouvelle si tout s'est bien passé, l'ancienne après un échec. Rien à défaire à la main.
 */
export function useInstantValue<V>(real: V, busy: boolean): [V, (value: V) => void] {
  const [chosen, setChosen] = useState<{ value: V } | null>(null);
  // Le choix s'oublie quand l'action finit : sinon il reparaîtrait, périmé, pendant une action suivante du même
  // composant (un choix refusé, puis un autre bouton). Mise à jour pendant le rendu, comme React le recommande
  // pour un état qui dépend du rendu précédent.
  const [wasBusy, setWasBusy] = useState(busy);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    if (!busy && chosen) setChosen(null);
  }
  return [busy && chosen ? chosen.value : real, (value: V) => setChosen({ value })];
}
