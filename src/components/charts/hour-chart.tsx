import { niceTicks, scale, valueDomain } from "@/lib/charts/scale";

/**
 * Une mesure heure par heure (ADR 0042, ADR 0059) : une courbe qui s'interrompt
 * aux heures sans relevé, jamais reliée par-dessus un trou ni ramenée à zéro.
 * Rendue par le serveur, sans script : le résumé est dans l'étiquette de
 * l'image, les valeurs dans un tableau dépliable.
 */
const WIDTH = 600;
const HEIGHT = 170;
const PAD = { top: 12, right: 14, bottom: 24, left: 48 };
const NUMBER = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 });
const HOUR = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
const DAY_HOUR = new Intl.DateTimeFormat("fr-BE", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });

export function HourChart({
  title,
  unit,
  slots,
  points,
}: {
  title: string;
  unit: string;
  /** Toutes les heures de la fenêtre, de la plus ancienne à la plus récente. */
  slots: Date[];
  /** Les heures qui ont des relevés. */
  points: { hour: Date; mean: number; min: number; max: number; readings: number }[];
}) {
  const byHour = new Map(points.map((p) => [p.hour.getTime(), p]));
  const series = slots.map((slot, index) => ({ slot, index, point: byHour.get(slot.getTime()) ?? null }));
  const present = series.filter((s): s is typeof s & { point: NonNullable<(typeof s)["point"]> } => s.point !== null);
  const domain = valueDomain(present.map((s) => s.point.mean));
  const ticks = niceTicks(domain[0], domain[1], 4).filter((t) => t >= domain[0] && t <= domain[1]);
  const x = (index: number) => scale(index, [0, Math.max(1, slots.length - 1)], [PAD.left, WIDTH - PAD.right]);
  const y = (value: number) => scale(value, domain, [HEIGHT - PAD.bottom, PAD.top]);
  // Des tronçons d'heures qui se suivent : une heure manquante coupe la courbe.
  const runs: (typeof present)[] = [];
  for (const s of present) {
    const run = runs.at(-1);
    if (run && run.at(-1)!.index === s.index - 1) run.push(s);
    else runs.push([s]);
  }
  const show = (value: number) => `${NUMBER.format(value)} ${unit}`;
  const missing = slots.length - present.length;
  const label = present.length
    ? `${title} : ${present.length} heure${present.length > 1 ? "s" : ""} relevée${present.length > 1 ? "s" : ""} sur ${slots.length}, de ${show(Math.min(...present.map((s) => s.point.min)))} à ${show(Math.max(...present.map((s) => s.point.max)))}${missing ? `, ${missing} heure${missing > 1 ? "s" : ""} sans relevé` : ""}.`
    : `${title} : aucun relevé sur ces ${slots.length} heures.`;
  const xTicks = [0, Math.round((slots.length - 1) / 3), Math.round(((slots.length - 1) * 2) / 3), slots.length - 1].filter(
    (v, i, all) => all.indexOf(v) === i,
  );

  return (
    <figure className="trend-chart">
      <figcaption className="trend-chart-title">
        <span>{title}</span>
        {missing > 0 && present.length > 0 && (
          <span className="mono tiny muted">
            {missing} heure{missing > 1 ? "s" : ""} sans relevé
          </span>
        )}
      </figcaption>
      <div className="trend-chart-plot">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img" aria-label={label}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="trend-grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(t)} y2={y(t)} />
              <text className="trend-axis" x={PAD.left - 6} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {NUMBER.format(t)}
              </text>
            </g>
          ))}
          {xTicks.map((index, i) => (
            <text
              key={index}
              className="trend-axis"
              x={x(index)}
              y={HEIGHT - 6}
              textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"}
            >
              {HOUR.format(slots[index]!)}
            </text>
          ))}
          {runs.map((run) =>
            run.length === 1 ? (
              <circle key={run[0]!.index} className="trend-dot" cx={x(run[0]!.index)} cy={y(run[0]!.point.mean)} r={3} />
            ) : (
              <polyline
                key={run[0]!.index}
                className="trend-line"
                points={run.map((s) => `${x(s.index).toFixed(1)},${y(s.point.mean).toFixed(1)}`).join(" ")}
              />
            ),
          )}
        </svg>
      </div>
      {present.length > 0 && (
        <details className="trend-table">
          <summary className="tiny">Voir les valeurs</summary>
          <div className="table-wrap" tabIndex={0} role="group" aria-label={`Tableau : ${title}`}>
            <table className="table">
              <caption className="sr">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">Heure</th>
                  <th scope="col" className="num">
                    Moyenne
                  </th>
                  <th scope="col" className="num">
                    Étendue
                  </th>
                  <th scope="col" className="num">
                    Relevés
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...series].reverse().map((s) => (
                  <tr key={s.index}>
                    <td className="tiny">{DAY_HOUR.format(s.slot)}</td>
                    <td className="num mono tiny">{s.point ? show(s.point.mean) : "pas de relevé"}</td>
                    <td className="num mono tiny">{s.point ? `${NUMBER.format(s.point.min)} – ${NUMBER.format(s.point.max)}` : "—"}</td>
                    <td className="num mono tiny">{s.point ? s.point.readings : 0}</td>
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
