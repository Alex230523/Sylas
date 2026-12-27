"use client";

import Link from "@/components/link";
import { useEffect, useMemo, useState } from "react";
import { replayTotals, type TimelineEvent } from "@/domains/travel/stats";
import { formatDayYear } from "../format";
import { AtlasMap, type AtlasPoint, type AtlasRoute } from "./atlas-map";

/**
 * « Rejouer ma vie en voyages » (atlas, 24/12/2026) : un curseur sur les
 * événements datés, lecture et pause, vitesse, retour au début, compteurs
 * cumulés ou limités à l'année en cours. Les liaisons entre étapes sont des
 * estimations à vol d'oiseau, jamais un tracé observé ; deux voyages ne sont
 * pas reliés entre eux. La liste sous ce bloc est la version statique.
 */
const SPEEDS = [1, 2, 4] as const;
const STEP_MS = 1600;

export function TimelineReplay({ events, mapReady = false }: { events: TimelineEvent[]; mapReady?: boolean }) {
  const [cursor, setCursor] = useState(events.length - 1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [mode, setMode] = useState<"cumulative" | "year">("cumulative");
  const last = events.length - 1;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setCursor((current) => {
        if (current >= last) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, STEP_MS / speed);
    return () => window.clearInterval(timer);
  }, [playing, speed, last]);

  const event = events[cursor];
  const totals = useMemo(() => {
    if (!event) return null;
    return replayTotals(events, { from: mode === "year" ? `${event.from.slice(0, 4)}-01-01` : null, until: event.from });
  }, [events, event, mode]);
  // La carte suit le curseur : les lieux et les liaisons de ce qui a commencé dans la fenêtre, rien d'autre.
  const drawn = useMemo(() => {
    const points = new Map<string, AtlasPoint>();
    const routes: AtlasRoute[] = [];
    if (!event) return { points: [], routes };
    const from = mode === "year" ? `${event.from.slice(0, 4)}-01-01` : null;
    for (const e of events) {
      if (e.from > event.from || (from && e.from < from)) continue;
      const line: [number, number][] = [];
      for (const stop of e.stops) {
        if (stop.latitude === null || stop.longitude === null) continue;
        line.push([stop.longitude, stop.latitude]);
        if (!points.has(stop.placeId))
          points.set(stop.placeId, {
            id: stop.placeId,
            name: stop.name,
            latitude: stop.latitude,
            longitude: stop.longitude,
            status: "visited",
            detail: formatDayYear(stop.arriveOn ?? e.from),
            href: `/voyages/lieux/${stop.placeId}`,
          });
      }
      // Une liaison par voyage : deux voyages ne sont jamais reliés entre eux.
      if (e.kind === "trip" && line.length >= 2) routes.push({ id: e.id, title: e.title, coordinates: line });
    }
    return { points: [...points.values()], routes };
  }, [events, event, mode]);
  if (!event || !totals) return null;

  const go = (index: number) => {
    setPlaying(false);
    setCursor(Math.max(0, Math.min(last, index)));
  };
  const play = () => {
    if (cursor >= last) setCursor(0);
    setPlaying(true);
  };

  return (
    <div className="stack" role="group" aria-label="Relecture des voyages">
      {mapReady && <AtlasMap label="Carte de la relecture" points={drawn.points} routes={drawn.routes} />}
      <div className="cluster">
        <button type="button" className="btn primary" onClick={() => (playing ? setPlaying(false) : play())}>
          {playing ? "Pause" : "Lire"}
        </button>
        <button type="button" className="btn" onClick={() => go(0)} disabled={cursor === 0}>
          Revenir au début
        </button>
        <button type="button" className="btn" onClick={() => go(cursor - 1)} disabled={cursor === 0}>
          Précédent
        </button>
        <button type="button" className="btn" onClick={() => go(cursor + 1)} disabled={cursor === last}>
          Suivant
        </button>
        <label className="field">
          <span>Vitesse</span>
          <select className="select" value={speed} onChange={(e) => setSpeed(Number(e.currentTarget.value) as (typeof SPEEDS)[number])}>
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                ×{s}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Compteurs</span>
          <select className="select" value={mode} onChange={(e) => setMode(e.currentTarget.value as "cumulative" | "year")}>
            <option value="cumulative">Cumulés depuis le début</option>
            <option value="year">Limités à l&apos;année affichée</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>
          Événement {cursor + 1} sur {events.length}
        </span>
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={cursor}
          aria-valuetext={`${event.title}, ${formatDayYear(event.from)}`}
          onChange={(e) => go(Number(e.currentTarget.value))}
        />
      </label>
      <div aria-live={playing ? "off" : "polite"}>
        <p style={{ margin: 0 }}>
          <b>{event.tripId ? <Link href={`/voyages/${event.tripId}`}>{event.title}</Link> : event.title}</b>
          <span className="tiny soft">
            {" "}
            · {event.from === event.to ? formatDayYear(event.from) : `du ${formatDayYear(event.from)} au ${formatDayYear(event.to)}`}
            {event.kind === "trip" ? ` · ${event.nights} nuit${event.nights > 1 ? "s" : ""}` : " · visite"}
          </span>
        </p>
        {event.kind === "trip" && event.stops.length > 0 && (
          <p className="tiny soft" style={{ margin: "2px 0 0" }}>
            {event.stops.map((s) => s.name).join(" ⇢ ")}
            {event.km > 0 ? ` · environ ${event.km} km entre étapes, à vol d'oiseau (liaisons estimées)` : ""}
          </p>
        )}
      </div>
      <dl className="cluster" style={{ margin: 0 }}>
        {(
          [
            ["Pays", totals.countries],
            ["Lieux", totals.places],
            ["Voyages", totals.trips],
            ["Nuits", totals.nights],
            ["Km à vol d'oiseau", totals.km],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt className="tiny soft">{label}</dt>
            <dd className="big" style={{ margin: 0 }}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="tiny soft" style={{ margin: 0 }}>
        {mode === "year" ? `Depuis le 1er janvier ${event.from.slice(0, 4)}` : "Depuis le premier événement daté"}, jusqu&apos;à cet
        événement compris. Les lieux visités sans date ne sont pas rejoués.
      </p>
    </div>
  );
}
