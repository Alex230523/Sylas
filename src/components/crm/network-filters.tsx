"use client";

import Link from "@/components/link";
import type { NetworkFacets } from "@/domains/crm/network";
import styles from "./network.module.css";

/**
 * Filtres de la carte (C10) : personne, projet, cercle, type de lien et, depuis 16F, organisation et dernier contact.
 * Ils estompent sans déplacer. Ce qui correspond hors de la carte est nommé dessous : une organisation dont personne
 * n'est dessiné ne doit pas passer pour vide.
 */
export const NO_FILTER = { q: "", project: "", group: "", family: "", organization: "", contact: "" };
export type Filters = typeof NO_FILTER;

/** Dernier échange ou dernière rencontre confirmée. */
const CONTACT: { key: string; label: string; test: (days: number | null) => boolean }[] = [
  { key: "mois", label: "Depuis un mois", test: (d) => d !== null && d <= 30 },
  { key: "trimestre", label: "Depuis trois mois", test: (d) => d !== null && d <= 91 },
  { key: "an", label: "Depuis un an", test: (d) => d !== null && d <= 365 },
  { key: "ancien", label: "Il y a plus d'un an", test: (d) => d !== null && d > 365 },
  { key: "aucun", label: "Aucun connu", test: (d) => d === null },
];

export function matchesFilters(n: NetworkFacets, f: Filters): boolean {
  // Un proche sans fiche n'a pas d'échange à dater : aucune période ne le retient.
  const contact = !f.contact || (n.contactDays !== undefined && CONTACT.find((c) => c.key === f.contact)!.test(n.contactDays));
  return (
    contact &&
    (!f.q || n.label.toLowerCase().includes(f.q.toLowerCase())) &&
    (!f.project || n.projects.includes(f.project)) &&
    (!f.group || n.groups.includes(f.group)) &&
    (!f.family || n.families.includes(f.family)) &&
    (!f.organization || (n.organizations ?? []).some((o) => o.id === f.organization))
  );
}

/** Une vue gardée, ou un choix qui n'existe plus : ce que l'écran ne peut pas montrer ne filtre pas. */
export function validFilters(
  f: Partial<Filters>,
  known: Record<"project" | "group" | "family" | "organization", ReadonlySet<string>>,
): Filters {
  const keep = (key: keyof typeof known) => (f[key] && known[key].has(f[key]) ? f[key] : "");
  return {
    q: f.q ?? "",
    project: keep("project"),
    group: keep("group"),
    family: keep("family"),
    organization: keep("organization"),
    contact: CONTACT.some((c) => c.key === f.contact) ? f.contact! : "",
  };
}

type Choice = { value: string; label: string };

export function NetworkFilters({
  filters,
  onChange,
  projects,
  groups,
  families,
  organizations,
  onMap,
  outside,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  projects: Choice[];
  /** Absent dans la vue d'une fiche. */
  groups?: Choice[];
  families: Choice[];
  organizations: Choice[];
  /** Personnes dessinées qui correspondent ; null sans filtre. */
  onMap: number | null;
  outside: { id: string; label: string }[];
}) {
  const select = (key: keyof Filters, label: string, all: string, choices: Choice[]) => (
    <label className="field">
      <span>{label}</span>
      <select className="select" value={filters[key]} onChange={(e) => onChange({ ...filters, [key]: e.target.value })}>
        <option value="">{all}</option>
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="stack" style={{ gap: 6 }}>
      <form className={`cluster ${styles.filters}`} role="search" aria-label="Filtres du réseau" onSubmit={(e) => e.preventDefault()}>
        <label className="field">
          <span>Personne</span>
          <input
            className="input"
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Chercher un nom"
          />
        </label>
        {select("project", "Projet", "Tous", projects)}
        {groups && select("group", "Cercle ou groupe", "Tous", groups)}
        {select("family", "Type de lien", "Tous", families)}
        {organizations.length > 0 && select("organization", "Organisation", "Toutes", organizations)}
        {select(
          "contact",
          "Dernier contact",
          "Peu importe",
          CONTACT.map((c) => ({ value: c.key, label: c.label })),
        )}
      </form>
      <div className="cluster tiny">
        <span role="status">
          {onMap !== null &&
            `${onMap} personne${onMap > 1 ? "s" : ""} sur la carte${outside.length > 0 ? `, ${outside.length} hors de la carte` : ""}.`}
        </span>
        {onMap !== null && (
          <button type="button" className="btn small" onClick={() => onChange(NO_FILTER)}>
            Effacer les filtres
          </button>
        )}
      </div>
      {onMap !== null && outside.length > 0 && (
        <details>
          <summary className={`tiny ${styles.outside}`}>Voir qui est hors de la carte</summary>
          <ul className={`cluster tiny ${styles.outsideList}`} aria-label="Correspondent hors de la carte">
            {outside.map((p) => (
              <li key={p.id}>
                <Link href={`/contacts/${p.id}?fiche=relationnelle`}>{p.label}</Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
