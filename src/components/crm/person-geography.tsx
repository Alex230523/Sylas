"use client";

import { useMemo, useState } from "react";
import type { AddressKind, AddressRow } from "@/domains/crm/geography";
import { WorldMap, type MapPinView } from "../memory/world-map";
import styles from "./geography.module.css";

/**
 * V7 C9 : la vue Géographique d'une fiche. Seules ses adresses personnelles et professionnelles actuelles, deux
 * filtres et deux repères (pin plein : domicile ; pin creux : travail). Cliquer un lieu met sa ligne en évidence,
 * et inversement. Sans position connue ou sans carte, la liste et les liens restent.
 */
export function PersonGeography({ rows, mapReady, others }: { rows: AddressRow[]; mapReady: boolean; others: number }) {
  const [shown, setShown] = useState<Record<"perso" | "travail", boolean>>({ perso: true, travail: true });
  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const visible = useMemo(() => rows.filter((r) => r.kind !== "autre" && shown[r.kind as "perso" | "travail"]), [rows, shown]);
  // Mémorisée : une nouvelle liste de pins reconstruit la carte (la sélection ne doit pas la recharger).
  const pins: MapPinView[] = useMemo(
    () =>
      visible
        .filter((r) => r.position)
        .map((r) => ({
          id: `adresse-${r.index}`,
          name: `${r.label} : ${r.city ?? r.text}`,
          latitude: r.position!.latitude,
          longitude: r.position!.longitude,
          // Pin plein pour le domicile, creux pour le travail : deux repères distincts.
          visited: r.kind === "perso",
          detail: "Position approximative : la ville",
          href: `#adresse-${r.index}`,
        })),
    [visible],
  );

  const copy = async (row: AddressRow) => {
    try {
      await navigator.clipboard.writeText(row.text);
      setCopied(row.index);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="stack">
      <fieldset className={`cluster ${styles.filters}`}>
        <legend className="sr">Adresses montrées</legend>
        {(["perso", "travail"] as const).map((kind) => (
          <label key={kind} className="toggle">
            <input type="checkbox" checked={shown[kind]} onChange={(e) => setShown({ ...shown, [kind]: e.target.checked })} />
            {kind === "perso" ? "Personnelles" : "Professionnelles"}
          </label>
        ))}
      </fieldset>
      {mapReady && pins.length > 0 && (
        <WorldMap
          pins={pins}
          label="Carte des adresses de la fiche"
          plannedLabel="travail"
          selected={selected}
          onSelect={(id) => {
            setSelected(id);
            document.getElementById(id)?.scrollIntoView({ block: "nearest" });
          }}
        />
      )}
      {visible.length === 0 ? (
        <p className="muted">
          {rows.length === 0
            ? "Aucune adresse dans la fiche. Ajoute une adresse personnelle ou professionnelle dans « Modifier la fiche »."
            : "Aucune adresse avec ces filtres."}
        </p>
      ) : (
        <ul className={styles.rows} aria-label="Adresses de la fiche">
          {visible.map((row) => {
            const id = `adresse-${row.index}`;
            return (
              <li key={row.index} id={id} className={styles.row} data-selected={selected === id ? "" : undefined}>
                <div className="stack" style={{ gap: 4 }}>
                  <span className="tiny muted">{row.label}</span>
                  <span>{row.text}</span>
                  <span className="tiny muted">
                    {row.position ? "Sur la carte à la précision de la ville." : "Position inconnue de SYLAS : pas de point sur la carte."}
                  </span>
                  <div className="cluster" style={{ marginTop: 4 }}>
                    <a className="btn small" href={row.mapsUrl} target="_blank" rel="noopener noreferrer">
                      Ouvrir dans Google Maps<span className="sr"> : {row.label}</span>
                    </a>
                    <button type="button" className="btn small" onClick={() => void copy(row)}>
                      Copier l&apos;adresse<span className="sr"> : {row.label}</span>
                    </button>
                    {mapReady && row.position && (
                      <button type="button" className="btn small" aria-pressed={selected === id} onClick={() => setSelected(id)}>
                        Voir sur la carte<span className="sr"> : {row.label}</span>
                      </button>
                    )}
                  </div>
                  {copied === row.index && (
                    <span role="status" className="tiny">
                      Adresse copiée.
                    </span>
                  )}
                </div>
                <Thumbnail kind={row.kind} city={row.city} country={row.countryCode} />
              </li>
            );
          })}
        </ul>
      )}
      {others > 0 && (
        <p className="tiny muted">
          {others === 1 ? "Une autre adresse" : `${others} autres adresses`} (ni domicile ni travail) reste dans la fiche, hors de cette
          vue.
        </p>
      )}
      <p className="tiny muted">
        Google Maps ne reçoit que le texte de l&apos;adresse, et seulement si tu cliques. Aucune position n&apos;est demandée à un service
        extérieur.
      </p>
    </div>
  );
}

/**
 * Miniature locale : pas une carte (SYLAS ne géocode pas), mais une vignette qui dit la ville et le pays. Décorative,
 * le texte de la rangée dit déjà tout.
 */
function Thumbnail({ kind, city, country }: { kind: AddressKind; city: string | null; country: string | null }) {
  return (
    <svg className={styles.thumb} viewBox="0 0 112 76" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="111" height="75" rx="10" fill="var(--panel-raised)" stroke="var(--border)" />
      <path d="M0 52 Q 30 40 56 50 T 112 44" fill="none" stroke="var(--border)" strokeWidth="1" />
      <path d="M18 0 L 30 76 M 70 0 L 82 76" fill="none" stroke="var(--border)" strokeWidth="1" />
      <g transform="translate(56 28)">
        <path
          d="M0 10 C -6 2, -8 -2, -8 -6 A 8 8 0 0 1 8 -6 C 8 -2, 6 2, 0 10 Z"
          fill={kind === "perso" ? "var(--accent)" : "var(--panel)"}
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
        <circle cx="0" cy="-6" r="2.5" fill={kind === "perso" ? "var(--panel)" : "var(--accent)"} />
      </g>
      <text x="56" y="62" textAnchor="middle" fontSize="10" fill="var(--text-soft)">
        {(city ?? "—").slice(0, 18)}
        {country ? ` · ${country}` : ""}
      </text>
    </svg>
  );
}
