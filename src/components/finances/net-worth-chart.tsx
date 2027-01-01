"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatCents, monthLabel } from "@/domains/finances/format";

/**
 * Patrimoine net mois par mois (une seule série) : ligne de 2 px dans
 * l'accent, voile à 10 %, point final cerclé de la couleur du panneau, valeur
 * de fin écrite à côté. Survol ou flèches du clavier : un réticule et la
 * valeur du mois ; le tableau des valeurs reste lisible sans survol.
 */
export type WorthPoint = { month: string; worthCents: number };

const HEIGHT = 180;
const PAD = { top: 14, right: 16, bottom: 26, left: 58 };
const SHORT_MONTH = new Intl.DateTimeFormat("fr-BE", { month: "short", timeZone: "UTC" });

/** Montant court pour l'axe : 850 €, 8,5 k€, 120 k€, 1,2 M€. */
export function compactEuros(cents: number): string {
  const euros = cents / 100;
  const abs = Math.abs(euros);
  const sign = euros < 0 ? "−" : "";
  const fmt = (v: number, digits: number) => v.toLocaleString("fr-BE", { maximumFractionDigits: digits });
  if (abs >= 1_000_000) return `${sign}${fmt(abs / 1_000_000, 1)} M€`;
  if (abs >= 10_000) return `${sign}${fmt(abs / 1000, 0)} k€`;
  if (abs >= 1000) return `${sign}${fmt(abs / 1000, 1)} k€`;
  return `${sign}${fmt(abs, 0)} €`;
}

/** Graduations « rondes » couvrant [min, max] (3 à 5 traits). */
function niceTicks(min: number, max: number): number[] {
  if (min === max) {
    const pad = Math.max(Math.abs(min) * 0.1, 10_000);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) ticks.push(Math.round(v));
  if (ticks[ticks.length - 1]! < max) ticks.push(ticks[ticks.length - 1]! + step);
  return ticks;
}

export function NetWorthChart({ points, label }: { points: WorthPoint[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(() => {
    const values = points.map((p) => p.worthCents);
    const ticks = niceTicks(Math.min(...values), Math.max(...values));
    const lo = ticks[0]!;
    const hi = ticks[ticks.length - 1]!;
    const plotW = width - PAD.left - PAD.right;
    const plotH = HEIGHT - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (points.length === 1 ? plotW / 2 : (i * plotW) / (points.length - 1));
    const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.worthCents).toFixed(1)}`).join(" ");
    const area = `${line} L${x(points.length - 1).toFixed(1)},${PAD.top + plotH} L${x(0).toFixed(1)},${PAD.top + plotH} Z`;
    return { ticks, x, y, line, area, plotH };
  }, [points, width]);

  if (!points.length) return null;
  const last = points.length - 1;
  const every = width < 420 ? 3 : width < 640 ? 2 : 1;
  const current = active ?? last;
  const shown = points[current]!;
  const endX = geometry.x(last);
  const endLabelLeft = endX > width - 120;

  const pick = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const plotW = width - PAD.left - PAD.right;
    const ratio = (clientX - rect.left - PAD.left) / (plotW || 1);
    setActive(Math.min(last, Math.max(0, Math.round(ratio * last))));
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div
        ref={box}
        className="chart"
        role="group"
        tabIndex={0}
        aria-label={`${label} : survol ou flèches gauche et droite pour lire chaque mois`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setActive(Math.max(0, (active ?? last) - 1));
          else if (e.key === "ArrowRight") setActive(Math.min(last, (active ?? last) + 1));
          else if (e.key === "Home") setActive(0);
          else if (e.key === "End") setActive(last);
          else return;
          e.preventDefault();
        }}
        style={{ position: "relative" }}
      >
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          aria-hidden="true"
          focusable="false"
          style={{ display: "block", maxWidth: "100%" }}
        >
          {geometry.ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={geometry.y(t)} y2={geometry.y(t)} stroke="var(--border)" strokeWidth={1} />
              <text x={PAD.left - 8} y={geometry.y(t)} dy="0.32em" textAnchor="end" className="chart-tick">
                {compactEuros(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % every === last % every ? (
              <text key={p.month} x={geometry.x(i)} y={HEIGHT - 8} textAnchor="middle" className="chart-tick">
                {SHORT_MONTH.format(new Date(`${p.month}T12:00:00Z`))}
              </text>
            ) : null,
          )}
          <path d={geometry.area} fill="var(--accent)" fillOpacity={0.1} />
          <path d={geometry.line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {active !== null && (
            <line
              x1={geometry.x(active)}
              x2={geometry.x(active)}
              y1={PAD.top}
              y2={PAD.top + geometry.plotH}
              stroke="var(--border-strong)"
              strokeWidth={1}
            />
          )}
          <circle
            cx={geometry.x(current)}
            cy={geometry.y(shown.worthCents)}
            r={4}
            fill="var(--accent)"
            stroke="var(--panel)"
            strokeWidth={2}
          />
          {active === null && (
            <text
              x={endLabelLeft ? endX - 10 : endX + 10}
              y={geometry.y(points[last]!.worthCents)}
              dy="-0.7em"
              textAnchor={endLabelLeft ? "end" : "start"}
              className="chart-value"
            >
              {formatCents(points[last]!.worthCents)}
            </text>
          )}
        </svg>
        {active !== null && (
          <div
            className="chart-tip"
            style={{ left: Math.min(Math.max(geometry.x(active) - 70, 0), width - 150), top: 0 }}
            aria-hidden="true"
          >
            <strong>{formatCents(shown.worthCents)}</strong>
            <span>{monthLabel(shown.month)}</span>
          </div>
        )}
        <p className="sr" aria-live="polite">
          {active !== null ? `${monthLabel(shown.month)} : ${formatCents(shown.worthCents)}` : ""}
        </p>
      </div>
      <details>
        <summary className="tiny">Voir les valeurs</summary>
        <div className="table-wrap" tabIndex={0} role="group" aria-label={`Tableau : ${label}`}>
          <table className="table">
            <caption className="sr">{label}</caption>
            <thead>
              <tr>
                <th scope="col">Fin de mois</th>
                <th scope="col" className="num">
                  Patrimoine net
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.month}>
                  <td>{monthLabel(p.month)}</td>
                  <td className="num">{formatCents(p.worthCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
