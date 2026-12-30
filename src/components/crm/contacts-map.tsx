"use client";

import Link from "@/components/link";
import { useMemo, useRef, useState } from "react";
import { cityOf, type CityGroup, type ContactsMap, type MapFilter } from "@/domains/crm/geography";
import { WorldMap, type MapPinView } from "../memory/world-map";
import styles from "./geography.module.css";
import board from "./map.module.css";

/**
 * V7 C9 : la carte générale du carnet. Les villes que SYLAS connaît déjà se placent sur la carte (précision de la
 * ville) ; toutes sont dans la liste par pays puis par ville, avec le nombre de personnes distinctes.
 *
 * « Ma carte », vue Lieux (étape 3) : la carte à gauche, un volet à droite. Sans ville choisie, le volet dit où Alex
 * connaît du monde (voyage à venir, villes les plus peuplées). Une ville choisie y pose sa fiche : qui y vit ou y
 * travaille, la ville dans Google Maps (jamais une rue ni un nom), et « Voir leurs liens » vers la vue Liens.
 */
export type TripNearby = { id: string; title: string; when: string | null; place: string; contacts: { id: string; name: string }[] };
type City = CityGroup & { country: string };

const KIND = { perso: "domicile", travail: "travail", autre: "autre" } as const;
const people = (n: number) => `${n} ${n > 1 ? "personnes" : "personne"}`;

export function ContactsMapView({
  map,
  mapReady,
  filter = "tout",
  top = [],
  trip = null,
  summary,
}: {
  map: ContactsMap;
  mapReady: boolean;
  filter?: MapFilter;
  top?: City[];
  trip?: TripNearby | null;
  summary?: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const aside = useRef<HTMLElement>(null);
  const pins: MapPinView[] = useMemo(
    () =>
      map.countries.flatMap((country) =>
        country.cities
          .filter((city) => city.position)
          .map((city) => ({
            id: city.key,
            name: `${city.name} : ${people(city.people.length)}`,
            latitude: city.position!.latitude,
            longitude: city.position!.longitude,
            visited: true,
            detail: country.name,
            href: `#ville-${encodeURIComponent(city.key)}`,
          })),
      ),
    [map],
  );
  const city = useMemo(() => (selected ? cityOf(map, selected) : null), [map, selected]);
  const countryOf = (key: string) => key.split("|")[0]!;
  // Depuis la carte ou le volet : la ville s'ouvre aussi dans la liste, pour qui lit sans la carte.
  const choose = (key: string, reveal = true) => {
    setSelected(key);
    setOpen((o) => new Set([...o, countryOf(key)]));
    requestAnimationFrame(() => {
      if (reveal) document.getElementById(`ville-${encodeURIComponent(key)}`)?.scrollIntoView({ block: "nearest" });
      aside.current?.scrollIntoView({ block: "nearest" });
    });
  };

  return (
    <div className={board.board}>
      <div className="stack">
        <section className="panel" aria-labelledby="contacts-par-lieu">
          <h2 id="contacts-par-lieu" className="lbl">
            <span>Par pays et par ville</span> <b>{map.total}</b>
          </h2>
          {summary && (
            <p className="tiny muted" style={{ marginBottom: 8 }}>
              {summary}
            </p>
          )}
          <div className="stack">
            {mapReady && pins.length > 0 && (
              <WorldMap pins={pins} label="Carte des contacts par ville" selected={selected} onSelect={(key) => choose(key)} />
            )}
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
                          <span className="chip">{people(country.count)}</span>
                        </summary>
                        <ul className="list" style={{ gap: 8, marginTop: 6 }}>
                          {country.cities.map((c) => (
                            <li
                              key={c.key}
                              id={`ville-${encodeURIComponent(c.key)}`}
                              className={styles.city}
                              data-selected={selected === c.key ? "" : undefined}
                            >
                              <div className="row" style={{ flexWrap: "wrap" }}>
                                <span>
                                  {c.name} <span className="tiny muted">· {c.people.length}</span>
                                </span>
                                <button
                                  type="button"
                                  className="btn small"
                                  aria-pressed={selected === c.key}
                                  onClick={() => choose(c.key, false)}
                                >
                                  {mapReady && c.position ? "Voir sur la carte" : "Voir la ville"}
                                  <span className="sr"> : {c.name}</span>
                                </button>
                              </div>
                              <ul className="cluster" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                {c.people.map((p) => (
                                  <li key={p.id}>
                                    <Link href={`/contacts/${p.id}?fiche=geographique`}>{p.name}</Link>
                                    <span className="tiny muted"> ({p.kinds.map((k) => KIND[k]).join(", ")})</span>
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
        </section>
      </div>

      <aside ref={aside} className={board.side} aria-label="À côté de la carte">
        {city ? (
          <CityCard city={city} filter={filter} onClose={() => setSelected(null)} />
        ) : (
          <section className="panel" aria-labelledby="ou-tu-connais">
            <h2 id="ou-tu-connais">Là où tu connais du monde</h2>
            {trip && (
              <div className={board.tile}>
                <h3 className={board.tileTitle}>Voyage à venir</h3>
                <p style={{ margin: 0 }}>
                  <Link href={`/voyages/${trip.id}`}>{trip.title}</Link>
                  {trip.when && <span className="tiny muted"> · {trip.when}</span>}
                </p>
                <p className="tiny" style={{ margin: 0 }}>
                  {people(trip.contacts.length)} du carnet à {trip.place} :{" "}
                  {trip.contacts.slice(0, 4).map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && ", "}
                      <Link href={`/contacts/${c.id}`}>{c.name}</Link>
                    </span>
                  ))}
                  {trip.contacts.length > 4 && ` et ${trip.contacts.length - 4} de plus`}.
                </p>
                <p className="tiny muted" style={{ margin: 0 }}>
                  D&apos;après leur adresse actuelle ; rien ne dit qu&apos;ils seront là à ces dates.
                </p>
              </div>
            )}
            <div className={board.tile}>
              <h3 className={board.tileTitle}>Par ville</h3>
              {top.length === 0 ? (
                <p className="tiny muted" style={{ margin: 0 }}>
                  Aucune ville dans les adresses du carnet (avec ce filtre).
                </p>
              ) : (
                <ol className={board.cities} aria-label="Villes où tu connais le plus de monde">
                  {top.map((c) => (
                    <li key={c.key}>
                      <button type="button" className="btn small" onClick={() => choose(c.key)}>
                        {c.name}
                        <span className="sr"> : voir la ville</span>
                      </button>
                      <span className="tiny muted">{c.country}</span>
                      <b>{c.people.length}</b>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}

function CityCard({ city, filter, onClose }: { city: City; filter: MapFilter; onClose: () => void }) {
  const links = `/contacts/reseau?ville=${encodeURIComponent(city.key)}${filter === "tout" ? "" : `&filtre=${filter}`}`;
  return (
    <section className={`panel ${board.docked}`} aria-labelledby="ville-choisie">
      <div className="row">
        <h2 id="ville-choisie">{city.name}</h2>
        <button type="button" className="btn small" onClick={onClose}>
          Fermer<span className="sr"> la ville</span>
        </button>
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        {city.country} · {people(city.people.length)}
        {city.position ? "" : " · pas encore sur la carte"}
      </p>
      <ul className={board.lines} aria-label={`Personnes à ${city.name}`}>
        {city.people.map((p) => (
          <li key={p.id} className={board.line}>
            <div>
              <Link href={`/contacts/${p.id}?fiche=geographique`}>{p.name}</Link>
              <p className="tiny muted">{p.kinds.map((k) => KIND[k]).join(", ")}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="cluster">
        <Link className="btn primary" href={links}>
          Voir leurs liens
        </Link>
        {city.mapsUrl && (
          <a className="btn" href={city.mapsUrl} target="_blank" rel="noopener noreferrer">
            Ouvrir dans Google Maps<span className="sr"> : {city.name} (nouvel onglet)</span>
          </a>
        )}
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Adresses actuelles seulement. Google Maps ne reçoit que le nom de la ville, et seulement si tu cliques.
      </p>
    </section>
  );
}
