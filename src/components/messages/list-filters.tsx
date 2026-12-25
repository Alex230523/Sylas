"use client";

import { useEffect, useState } from "react";
import {
  CHANNELS,
  FILTER_FAMILIES,
  initialFilter,
  restoredFilter,
  toggled,
  valuesIn,
  type Conversation,
  type Filter,
  type FilterFamily,
} from "@/domains/messages/inbox";
import type { Option } from "./links";
import styles from "./inbox.module.css";

/**
 * Les filtres de la liste (Communication V7, MSG5, étape 16B) : plusieurs valeurs par famille, familles combinées. Ce qui
 * est actif reste écrit sous la recherche, panneau ouvert ou fermé, et se retire d'un clic.
 */
const FAMILY_LABELS: Record<FilterFamily, string> = {
  channels: "Plateforme",
  kinds: "Type",
  projects: "Projet ou contexte",
  categories: "Catégorie",
  persons: "Contact",
  accounts: "Compte",
};
const KINDS: Record<Conversation["kind"], string> = { dm: "Messages privés", group: "Groupes", mention: "Mentions" };
const TASKS: Record<Filter["task"], string> = { all: "Tout", linked: "Avec tâche", open: "Sans tâche" };

export type Offered = Record<FilterFamily, Option[]>;

/** Seulement ce que la liste contient : une case cochée donne toujours au moins une conversation. */
export function offeredFilters(
  items: readonly Conversation[],
  names: { contacts: readonly Option[]; contexts: readonly Option[]; categories: readonly Option[] },
  contact?: string,
): Offered {
  const present = (family: FilterFamily) => new Set(items.flatMap((i) => valuesIn(i, family)));
  const among = (family: FilterFamily, options: readonly Option[], also?: string) => {
    const ids = present(family);
    return options.filter((o) => ids.has(o.id) || o.id === also);
  };
  const accounts = new Map(items.flatMap((i) => (i.account && i.accountId ? [[i.accountId, i.account] as const] : [])));
  return {
    channels: among(
      "channels",
      CHANNELS.map((id) => ({ id, label: id })),
    ),
    kinds: among(
      "kinds",
      Object.entries(KINDS).map(([id, label]) => ({ id, label })),
    ),
    projects: among("projects", names.contexts),
    categories: among("categories", names.categories),
    persons: among("persons", names.contacts, contact),
    accounts: [...accounts].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, "fr", { numeric: true })),
  };
}

/** Gardés dans cet onglet du navigateur, pour les retrouver en revenant de Contacts. Le texte cherché n'est jamais gardé. */
const KEY = "sylas.messages.filtres";
export function useListFilters(offered: Offered, contact?: string) {
  const [filters, setFilters] = useState<Filter>({ ...initialFilter, persons: contact ? [contact] : [] });
  const [initialOffer] = useState(offered);
  useEffect(() => {
    // Un lien venu d'une fiche dit déjà quoi montrer.
    if (contact) return;
    try {
      const saved: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");
      const ids = Object.fromEntries(FILTER_FAMILIES.map((f) => [f, initialOffer[f].map((o) => o.id)])) as Record<FilterFamily, string[]>;
      // Lu après l'hydratation : le serveur ne connaît pas ce choix.
      if (saved) queueMicrotask(() => setFilters(restoredFilter(saved, ids)));
    } catch {
      // Stockage refusé ou illisible : aucun filtre.
    }
  }, [contact, initialOffer]);
  const change = (next: Filter) => {
    setFilters(next);
    try {
      const { term: _term, ...kept } = next;
      window.sessionStorage.setItem(KEY, JSON.stringify(kept));
    } catch {
      // Stockage refusé : le choix vaut pour cette page.
    }
  };
  return [filters, change] as const;
}

export const activeCount = (filters: Filter) =>
  FILTER_FAMILIES.reduce((n, family) => n + filters[family].length, 0) + (filters.task === "all" ? 0 : 1);

export function FilterPanel({ filters, offered, onChange }: { filters: Filter; offered: Offered; onChange: (next: Filter) => void }) {
  return (
    <div className={styles.filters}>
      <p className="tiny soft">Coche plusieurs valeurs : elles s&apos;ajoutent dans une famille, et les familles se combinent.</p>
      {FILTER_FAMILIES.filter((family) => offered[family].length > 0).map((family) => (
        <details key={family} className={styles.family} open={family === "channels" || family === "kinds" || undefined}>
          <summary>
            {FAMILY_LABELS[family]}
            {filters[family].length > 0 && <span className="tiny soft"> · {filters[family].length}</span>}
          </summary>
          <div role="group" aria-label={FAMILY_LABELS[family]} className={styles.choices}>
            {offered[family].map((o) => (
              <label key={o.id}>
                <input type="checkbox" checked={filters[family].includes(o.id)} onChange={() => onChange(toggled(filters, family, o.id))} />{" "}
                <span>{o.label}</span>
              </label>
            ))}
          </div>
        </details>
      ))}
      <label className="field">
        <span>Suivi</span>
        <select className="select" value={filters.task} onChange={(e) => onChange({ ...filters, task: e.target.value as Filter["task"] })}>
          {Object.entries(TASKS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function ActiveFilters({ filters, offered, onChange }: { filters: Filter; offered: Offered; onChange: (next: Filter) => void }) {
  if (!activeCount(filters)) return null;
  const chip = (key: string, label: string, next: Filter) => (
    <button key={key} type="button" className="btn small" aria-label={`Retirer le filtre ${label}`} onClick={() => onChange(next)}>
      {label} ×
    </button>
  );
  return (
    <div className={`cluster ${styles.active}`} role="group" aria-label="Filtres actifs">
      {FILTER_FAMILIES.flatMap((family) =>
        filters[family].map((id) =>
          chip(`${family}/${id}`, offered[family].find((o) => o.id === id)?.label ?? "Plus dans la liste", toggled(filters, family, id)),
        ),
      )}
      {filters.task !== "all" && chip("task", TASKS[filters.task], { ...filters, task: "all" })}
      <button type="button" className="btn small" onClick={() => onChange({ ...initialFilter, term: filters.term })}>
        Réinitialiser
      </button>
    </div>
  );
}
