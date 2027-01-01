"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/**
 * Volume d'entraînement par semaine (une seule série : les minutes) : barres
 * dans l'accent, extrémités arrondies de 4 px posées sur la ligne de base,
 * 2 px de vide entre deux barres, grille discrète. Survol ou flèches du
 * clavier : la semaine, ses minutes, séances et kilomètres ; le tableau des
 * valeurs reste lisible sans survol.
 */
export type WeekPoint = { weekStart: string; sessions: number; minutes: number; distanceKm: number };

const HEIGHT = 170;
const PAD = { top: 12, right: 12, bottom: 26, left: 44 };
const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "UTC" });

function weekLabel(weekStart: string): string {
  return `semaine du ${DAY.format(new Date(`${weekStart}T12:00:00Z`))}`;
}

function hours(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** Graduations rondes en minutes (0, 60, 120…). */
function ticks(max: number): number[] {
  const top = Math.max(60, Math.ceil(max / 60) * 60);
  const step = top <= 240 ? 60 : top <= 600 ? 120 : 240;
  const out: number[] = [];
  for (let v = 0; v <= top; v += step) out.push(v);
  if (out[out.length - 1]! < max) out.push(out[out.length - 1]! + step);
  return out;
}

export function VolumeChart({ weeks, label }: { weeks: WeekPoint[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(() => {
    const grid = ticks(Math.max(...weeks.map((w) => w.minutes), 0));
    const top = grid[grid.length - 1]!;
    const plotW = width - PAD.left - PAD.right;
    const plotH = HEIGHT - PAD.top - PAD.bottom;
    const slot = plotW / Math.max(weeks.length, 1);
    const bar = Math.max(4, Math.min(28, slot - 2));
    const x = (i: number) => PAD.left + i * slot + (slot - bar) / 2;
    const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
    return { grid, x, y, bar, slot, plotH, base: PAD.top + plotH };
  }, [weeks, width]);

  if (!weeks.length) return null;
  const last = weeks.length - 1;
  const every = width < 420 ? 3 : width < 640 ? 2 : 1;
  const shown = active === null ? null : weeks[active]!;

  /** Barre aux coins du haut arrondis (4 px), posée à plat sur la ligne de base. */
  const barPath = (i: number, minutes: number) => {
    const x0 = geometry.x(i);
    const y0 = geometry.y(minutes);
    const h = geometry.base - y0;
    if (h <= 0) return "";
    const r = Math.min(4, geometry.bar / 2, h);
    const x1 = x0 + geometry.bar;
    return `M${x0},${geometry.base} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x1 - r} Q${x1},${y0} ${x1},${y0 + r} V${geometry.base} Z`;
  };

  const pick = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const index = Math.floor((clientX - rect.left - PAD.left) / (geometry.slot || 1));
    setActive(index >= 0 && index <= last ? index : null);
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div
        ref={box}
        className="chart"
        role="group"
        tabIndex={0}
        aria-label={`${label} : survol ou flèches gauche et droite pour lire chaque semaine`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setActive(Math.max(0, (active ?? last + 1) - 1));
          else if (e.key === "ArrowRight") setActive(Math.min(last, (active ?? -1) + 1));
          else if (e.key === "Home") setActive(0);
          else if (e.key === "End") setActive(last);
          else return;
          e.preventDefault();
        }}
      >
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          aria-hidden="true"
          focusable="false"
          style={{ display: "block", maxWidth: "100%" }}
        >
          {geometry.grid.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={geometry.y(t)} y2={geometry.y(t)} stroke="var(--border)" strokeWidth={1} />
              <text x={PAD.left - 8} y={geometry.y(t)} dy="0.32em" textAnchor="end" className="chart-tick">
                {t === 0 ? "0" : `${t / 60} h`}
              </text>
            </g>
          ))}
          {weeks.map((w, i) => (
            <g key={w.weekStart}>
              {active === i && (
                <rect
                  x={geometry.x(i) - 1}
                  y={PAD.top}
                  width={geometry.bar + 2}
                  height={geometry.plotH}
                  fill="var(--accent)"
                  fillOpacity={0.06}
                />
              )}
              <path d={barPath(i, w.minutes)} fill="var(--accent)" fillOpacity={active === null || active === i ? 0.9 : 0.45} />
              {i % every === last % every && (
                <text x={geometry.x(i) + geometry.bar / 2} y={HEIGHT - 8} textAnchor="middle" className="chart-tick">
                  {DAY.format(new Date(`${w.weekStart}T12:00:00Z`))}
                </text>
              )}
            </g>
          ))}
        </svg>
        {shown && active !== null && (
          <div
            className="chart-tip"
            style={{ left: Math.min(Math.max(geometry.x(active) - 60, 0), width - 160), top: 0 }}
            aria-hidden="true"
          >
            <strong>{hours(shown.minutes)}</strong>
            <span>
              {shown.sessions} séance{shown.sessions > 1 ? "s" : ""}
              {shown.distanceKm ? ` · ${shown.distanceKm.toLocaleString("fr-BE")} km` : ""}
            </span>
            <span>{weekLabel(shown.weekStart)}</span>
          </div>
        )}
        <p className="sr" aria-live="polite">
          {shown ? `${weekLabel(shown.weekStart)} : ${hours(shown.minutes)}, ${shown.sessions} séance(s)` : ""}
        </p>
      </div>
      <details>
        <summary className="tiny">Voir les valeurs</summary>
        <div className="table-wrap" tabIndex={0} role="group" aria-label={`Tableau : ${label}`}>
          <table className="table">
            <caption className="sr">{label}</caption>
            <thead>
              <tr>
                <th scope="col">Semaine</th>
                <th scope="col" className="num">
                  Temps
                </th>
                <th scope="col" className="num">
                  Séances
                </th>
                <th scope="col" className="num">
                  Distance
                </th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.weekStart}>
                  <td>{weekLabel(w.weekStart)}</td>
                  <td className="num">{hours(w.minutes)}</td>
                  <td className="num">{w.sessions}</td>
                  <td className="num">{w.distanceKm ? `${w.distanceKm.toLocaleString("fr-BE")} km` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
