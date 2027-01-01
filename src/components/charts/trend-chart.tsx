"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { dayRange, niceTicks, rollingMean, scale, segments, summary, valueDomain } from "@/lib/charts/scale";
import { formatHours, formatMetric, type ScalarMetricKind } from "@/domains/health/measures";

/**
 * Évolution d'une mesure jour par jour (ADR 0042) : une courbe fine, une
 * grille discrète, le dernier point marqué ; au survol (ou au doigt), une
 * ligne verticale et la valeur du jour. La même chose en tableau, dépliable.
 * Une seule série par graphique : le titre la nomme, pas de légende.
 */
export type TrendKind = ScalarMetricKind | "sleep_hours" | "number";

const NUMBER = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 2 });
/** « number » : une valeur quelconque et son unité (une analyse de sang, par exemple). */
const formatWith = (kind: TrendKind, unit: string | null, v: number) =>
  kind === "sleep_hours" ? formatHours(v) : kind === "number" ? `${NUMBER.format(v)}${unit ? ` ${unit}` : ""}` : formatMetric(kind, v);
const DAY = new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (day: string, short = false) => (short ? SHORT : DAY).format(new Date(`${day}T12:00:00Z`));

const HEIGHT = 170;
const PAD = { top: 12, right: 14, bottom: 24, left: 48 };

export function TrendChart({
  title,
  kind,
  points,
  from,
  to,
  maxGap = 3,
  unit = null,
  band = null,
  smooth = false,
}: {
  title: string;
  kind: TrendKind;
  /** Unité d'une valeur « number ». */
  unit?: string | null;
  /** Zone normale (bornes basse et haute, l'une ou l'autre) : une bande claire derrière la courbe. */
  band?: [number | null, number | null] | null;
  /** Trace aussi la moyenne glissante sur 7 jours (4 mesures au moins dans la fenêtre), en trait fin. */
  smooth?: boolean;
  points: { day: string; value: number }[];
  from: string;
  to: string;
  /** Jours sans mesure au-delà desquels la courbe s'interrompt (une pesée par semaine : plus large). */
  maxGap?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(240, el.clientWidth)));
    observer.observe(el);
    setWidth(Math.max(240, el.clientWidth));
    return () => observer.disconnect();
  }, []);

  const days = useMemo(() => dayRange(from, to), [from, to]);
  const sorted = useMemo(
    () => [...points].filter((p) => p.day >= from && p.day <= to).sort((a, b) => a.day.localeCompare(b.day)),
    [points, from, to],
  );
  const trend = useMemo(() => (smooth ? rollingMean(sorted) : []), [smooth, sorted]);
  const format = (k: TrendKind, v: number) => formatWith(k, unit, v);
  const domain = useMemo(
    () => valueDomain([...sorted.map((p) => p.value), ...[band?.[0], band?.[1]].filter((v): v is number => typeof v === "number")]),
    [sorted, band],
  );
  const ticks = niceTicks(domain[0], domain[1], 4).filter((t) => t >= domain[0] && t <= domain[1]);
  // Un index des jours : sur plusieurs années, chercher chaque jour dans la liste à chaque point ralentissait le survol.
  const dayIndex = useMemo(() => new Map(days.map((day, index) => [day, index])), [days]);
  const x = (day: string) => scale(dayIndex.get(day) ?? 0, [0, Math.max(1, days.length - 1)], [PAD.left, width - PAD.right]);
  const y = (v: number) => scale(v, domain, [HEIGHT - PAD.bottom, PAD.top]);
  const stats = summary(sorted.map((p) => p.value));
  const last = sorted.at(-1);
  // Quelques dates sous l'axe : le début, la fin, et deux entre les deux.
  const xTicks = [...new Set([0, Math.round((days.length - 1) / 3), Math.round(((days.length - 1) * 2) / 3), days.length - 1])].map(
    (i) => days[i]!,
  );
  const label = stats
    ? `${title}, du ${dayLabel(from, true)} au ${dayLabel(to, true)} : ${sorted.length} jour${sorted.length > 1 ? "s" : ""} mesuré${sorted.length > 1 ? "s" : ""}, de ${format(kind, stats.min)} à ${format(kind, stats.max)}, moyenne ${format(kind, stats.mean)}${last ? `, dernière valeur ${format(kind, last.value)} le ${dayLabel(last.day, true)}` : ""}.`
    : `${title} : aucune mesure sur la période.`;
  const fullLabel = trend.length > 1 ? `${label} Trait fin : moyenne glissante sur 7 jours.` : label;

  const pick = (clientX: number) => {
    const box = wrap.current?.getBoundingClientRect();
    if (!box || !sorted.length) return;
    const px = clientX - box.left;
    let best = 0;
    for (let i = 1; i < sorted.length; i++) if (Math.abs(x(sorted[i]!.day) - px) < Math.abs(x(sorted[best]!.day) - px)) best = i;
    setHover(best);
  };
  const shown = hover !== null ? sorted[hover] : null;

  return (
    <figure className="trend-chart">
      <figcaption className="trend-chart-title">
        <span>{title}</span>
        {last && (
          <span className="mono tiny muted">
            dernière : {format(kind, last.value)} ({dayLabel(last.day, true)})
          </span>
        )}
      </figcaption>
      <div
        ref={wrap}
        className="trend-chart-plot"
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
      >
        <svg width={width} height={HEIGHT} role="img" aria-label={fullLabel}>
          {band && (band[0] !== null || band[1] !== null) && (
            <rect
              className="trend-band"
              x={PAD.left}
              width={width - PAD.left - PAD.right}
              y={y(band[1] ?? domain[1])}
              height={Math.max(0, y(band[0] ?? domain[0]) - y(band[1] ?? domain[1]))}
            />
          )}
          {ticks.map((t) => (
            <g key={t}>
              <line className="trend-grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
              <text className="trend-axis" x={PAD.left - 6} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {kind === "sleep_hours"
                  ? `${Math.round(t * 10) / 10} h`
                  : new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 }).format(t)}
              </text>
            </g>
          ))}
          {xTicks.map((d, i) => (
            <text
              key={d}
              className="trend-axis"
              x={x(d)}
              y={HEIGHT - 6}
              textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"}
            >
              {dayLabel(d, true)}
            </text>
          ))}
          {segments(sorted, maxGap).map((seg) =>
            seg.length === 1 ? (
              <circle key={seg[0]!.day} className="trend-dot" cx={x(seg[0]!.day)} cy={y(seg[0]!.value)} r={3} />
            ) : (
              <polyline
                key={seg[0]!.day}
                className="trend-line"
                points={seg.map((p) => `${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")}
              />
            ),
          )}
          {trend.length > 1 &&
            segments(trend, maxGap).map((seg) =>
              seg.length > 1 ? (
                <polyline
                  key={`t${seg[0]!.day}`}
                  className="trend-smooth"
                  points={seg.map((p) => `${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")}
                />
              ) : null,
            )}
          {last && <circle className="trend-last" cx={x(last.day)} cy={y(last.value)} r={4} />}
          {shown && (
            <g>
              <line className="trend-cross" x1={x(shown.day)} x2={x(shown.day)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />
              <circle className="trend-last" cx={x(shown.day)} cy={y(shown.value)} r={4} />
            </g>
          )}
        </svg>
        {shown && (
          <p className="trend-tip tiny" aria-hidden="true" style={{ left: Math.min(Math.max(x(shown.day), 70), width - 70) }}>
            <b>{format(kind, shown.value)}</b> · {dayLabel(shown.day)}
          </p>
        )}
      </div>
      {trend.length > 1 && <p className="tiny muted">Trait fin : moyenne glissante sur 7 jours.</p>}
      {sorted.length > 0 && (
        <details className="trend-table">
          <summary className="tiny">Voir les valeurs</summary>
          <div className="table-wrap" tabIndex={0} role="group" aria-label={`Tableau : ${title}`}>
            <table className="table">
              <caption className="sr">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">Jour</th>
                  <th scope="col" className="num">
                    Valeur
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...sorted].reverse().map((p) => (
                  <tr key={p.day}>
                    <td className="tiny">{dayLabel(p.day)}</td>
                    <td className="num mono tiny">{format(kind, p.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}
