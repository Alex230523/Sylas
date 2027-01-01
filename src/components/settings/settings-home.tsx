"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "@/components/link";
import { searchSettings, SETTING_GROUPS, type SettingPage, type SettingState } from "@/lib/settings/registry";

export type SettingRow = SettingPage & { state: SettingState | null };

const RECENT_KEY = "sylas.reglages.recents";
const RECENT_MAX = 4;
const noSubscription = () => () => {};

function readRecent(): string {
  try {
    return window.localStorage.getItem(RECENT_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function parseRecent(saved: string): string[] {
  try {
    const list: unknown = JSON.parse(saved);
    return Array.isArray(list) ? list.filter((href): href is string => typeof href === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/**
 * L'accueil des Réglages (01/01/2027) : une recherche, puis les sept groupes. Chaque ligne mène à sa page et montre son
 * état quand SYLAS le connaît. La recherche filtre sur place : rien n'est envoyé.
 */
export function SettingsHome({ rows }: { rows: SettingRow[] }) {
  const [query, setQuery] = useState("");
  // Les pages ouvertes récemment, gardées dans ce navigateur seulement ; un stockage refusé ne casse rien.
  const saved = useSyncExternalStore(noSubscription, readRecent, () => "[]");
  const recent = parseRecent(saved);
  const remember = (href: string) => {
    try {
      const next = [href, ...recent.filter((h) => h !== href)].slice(0, RECENT_MAX);
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // Pas de stockage : l'accueil s'affiche sans cette liste.
    }
  };
  const recentRows = recent.map((href) => rows.find((r) => r.href === href)).filter((r): r is SettingRow => Boolean(r));
  const found = new Set(searchSettings(query, rows).map((p) => p.href));
  const groups = SETTING_GROUPS.map((group) => ({ ...group, rows: rows.filter((r) => r.group === group.id && found.has(r.href)) })).filter(
    (group) => group.rows.length > 0,
  );

  return (
    <div className="stack">
      <div role="search" aria-label="Chercher un réglage">
        <label className="field">
          <span>Chercher un réglage</span>
          <input
            className="input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="signature, Strava, plafond…"
            autoComplete="off"
          />
        </label>
      </div>
      <p className="tiny soft" role="status">
        {query.trim() ? `${found.size} réglage${found.size > 1 ? "s" : ""} trouvé${found.size > 1 ? "s" : ""}` : ""}
      </p>
      {!query.trim() && recentRows.length > 0 && (
        <nav className="cluster" aria-label="Ouverts récemment">
          <span className="tiny soft">Ouverts récemment</span>
          {recentRows.map((row) => (
            <Link key={row.href} href={row.href} className="btn small" onClick={() => remember(row.href)}>
              {row.title}
            </Link>
          ))}
        </nav>
      )}
      {groups.length === 0 ? (
        <p className="soft">Aucun réglage ne correspond à « {query.trim()} ».</p>
      ) : (
        <div className="g settings-groups">
          {groups.map((group) => (
            <section key={group.id} className="panel s6" aria-labelledby={`groupe-${group.id}`}>
              <h2 id={`groupe-${group.id}`} className="lbl">
                <span>{group.label}</span>
                <b>{group.rows.length}</b>
              </h2>
              <p className="tiny soft">{group.text}</p>
              <ul className="settings-rows">
                {group.rows.map((row) => (
                  <li key={row.href}>
                    <Link href={row.href} className="settings-row" onClick={() => remember(row.href)}>
                      <span className="settings-row-main">
                        <strong>{row.title}</strong>
                        <span className="tiny soft">{row.text}</span>
                      </span>
                      {row.state && (
                        <span className="settings-row-state tiny">
                          <span className="dot" data-status={row.state.tone} aria-hidden="true" />
                          {row.state.label}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
