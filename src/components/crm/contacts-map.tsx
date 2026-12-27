"use client";

import Link from "@/components/link";
import { useMemo, useState } from "react";
import type { ContactsMap } from "@/domains/crm/geography";
import { WorldMap, type MapPinView } from "../memory/world-map";
import styles from "./geography.module.css";

/**
 * V7 C9 : la carte générale du carnet. Les villes que SYLAS connaît déjà se placent sur la carte (précision de la
 * ville) ; toutes sont dans la liste par pays puis par ville, avec le nombre de personnes distinctes. Cliquer un pin
 * met sa ville en évidence dans la liste, et « Voir sur la carte » fait l'inverse.
 */
export function ContactsMapView({ map, mapReady }: { map: ContactsMap; mapReady: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const pins: MapPinView[] = useMemo(
    () =>
      map.countries.flatMap((country) =>
        country.cities
          .filter((city) => city.position)
          .map((city) => ({
            id: city.key,
            name: `${city.name} : ${city.people.length} ${city.people.length > 1 ? "personnes" : "personne"}`,
            latitude: city.position!.latitude,
            longitude: city.position!.longitude,
            visited: true,
            detail: country.name,
            href: `#ville-${encodeURIComponent(city.key)}`,
          })),
      ),
    [map],
  );
  const countryOf = (key: string) => key.split("|")[0]!;
  const choose = (key: string) => {
    setSelected(key);
    setOpen((o) => new Set([...o, countryOf(key)]));
    requestAnimationFrame(() => document.getElementById(`ville-${encodeURIComponent(key)}`)?.scrollIntoView({ block: "nearest" }));
  };

  return (
    <div className="stack">
      {mapReady && pins.length > 0 && <WorldMap pins={pins} label="Carte des contacts par ville" selected={selected} onSelect={choose} />}
      {map.countries.length === 0 ? (
        <p className="muted">Aucune adresse avec une ville ou un pays dans le carnet (avec ce filtre).</p>
      ) : (
        <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Contacts par pays et par ville">
          {map.countries.map((country) => {
            const key = country.code ?? "?";
            return (
              <li key={key}>
                <details
                  className={styles.country}
                  open={open.has(key)}
                  onToggle={(e) => {
                    const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                    setOpen((o) => {
                      const next = new Set(o);
                      if (isOpen) next.add(key);
                      else next.delete(key);
                      return next;
                    });
                  }}
                >
                  <summary>
                    <strong>{country.name}</strong>
                    <span className="chip">
                      {country.count} {country.count > 1 ? "personnes" : "personne"}
                    </span>
                  </summary>
                  <ul className="list" style={{ gap: 8, marginTop: 6 }}>
                    {country.cities.map((city) => (
                      <li
                        key={city.key}
                        id={`ville-${encodeURIComponent(city.key)}`}
                        className={styles.city}
                        data-selected={selected === city.key ? "" : undefined}
                      >
                        <div className="row" style={{ flexWrap: "wrap" }}>
                          <span>
                            {city.name} <span className="tiny muted">· {city.people.length}</span>
                          </span>
                          {mapReady && city.position && (
                            <button
                              type="button"
                              className="btn small"
                              aria-pressed={selected === city.key}
                              onClick={() => setSelected(city.key)}
                            >
                              Voir sur la carte<span className="sr"> : {city.name}</span>
                            </button>
                          )}
                        </div>
                        <ul className="cluster" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                          {city.people.map((p) => (
                            <li key={p.id}>
                              <Link href={`/contacts/${p.id}?fiche=geographique`}>{p.name}</Link>
                              <span className="tiny muted">
                                {" "}
                                ({p.kinds.map((k) => (k === "perso" ? "domicile" : k === "travail" ? "travail" : "autre")).join(", ")})
                              </span>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
