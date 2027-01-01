import { formatCents, formatWholeCents, shortMonthLabel } from "@/domains/finances/format";
import type { Projection } from "@/domains/finances/projection";
import { formatDay } from "../format";

/**
 * Graphes de la page Finances (plan unique 26, maquette M7). Composants serveur, SVG sans
 * bibliothèque : le dessin ne fait que répéter un tableau, toujours présent pour les lecteurs
 * d'écran et sous « Voir les valeurs ».
 */

export type MonthBar = {
  month: string;
  /** Réel (passé par la banque). */
  incomeCents: number;
  spentCents: number;
  /** Prévu (à venir). */
  plannedIncomeCents: number;
  plannedSpentCents: number;
  kind: "past" | "current" | "ahead";
  /** Aucune transaction ce mois-là (un mois passé) : « pas de données », pas 0 €. */
  empty: boolean;
};

const SLOT = 78;
const TOP = 12;
const HEIGHT = 170;
const BASE = TOP + HEIGHT;
const BLUE = "#1d4ed8";
const ORANGE = "#e8891c";
const BLUE_LIGHT = "#c7d2fe";
const ORANGE_LIGHT = "#fad7ae";

/** Neuf paires de barres : six mois jusqu'au mois en cours, puis trois mois prévus, séparés d'un trait. */
export function FlowBars({ bars, caption }: { bars: MonthBar[]; caption: string }) {
  const max = Math.max(1, ...bars.map((b) => Math.max(b.incomeCents + b.plannedIncomeCents, b.spentCents + b.plannedSpentCents)));
  const h = (cents: number) => (cents > 0 ? Math.max(2, Math.round((cents / max) * HEIGHT)) : 0);
  const width = bars.length * SLOT + 20;
  const split = bars.findIndex((b) => b.kind === "ahead");
  return (
    <figure className="flow-bars">
      <svg viewBox={`0 0 ${width} ${BASE + 26}`} width="100%" aria-hidden="true" focusable="false">
        <line x1="0" x2={width} y1={BASE} y2={BASE} stroke="var(--border)" />
        {split > 0 && (
          <line
            x1={10 + split * SLOT - 6}
            x2={10 + split * SLOT - 6}
            y1={TOP - 8}
            y2={BASE + 4}
            stroke="var(--border-strong)"
            strokeDasharray="4 4"
          />
        )}
        {bars.map((b, i) => {
          const x = 10 + i * SLOT + 8;
          const pair = (real: number, planned: number, dx: number, solid: string, light: string, stroke: string) => {
            const hr = h(real);
            const hp = h(real + planned) - hr;
            return (
              <>
                {hr > 0 && <rect x={x + dx} y={BASE - hr} width="26" height={hr} rx="3" fill={solid} />}
                {hp > 0 && (
                  <rect
                    x={x + dx + 0.5}
                    y={BASE - hr - hp + 0.5}
                    width="25"
                    height={Math.max(1, hp - 1)}
                    rx="3"
                    fill={light}
                    stroke={stroke}
                    strokeDasharray="3 2"
                  />
                )}
              </>
            );
          };
          return (
            <g key={b.month}>
              {pair(b.incomeCents, b.plannedIncomeCents, 0, BLUE, BLUE_LIGHT, BLUE)}
              {pair(b.spentCents, b.plannedSpentCents, 30, ORANGE, ORANGE_LIGHT, "#b45309")}
              <text
                x={x + 28}
                y={BASE + 18}
                textAnchor="middle"
                fontSize="12"
                fill={b.kind === "current" ? "var(--text)" : "var(--text-soft)"}
                fontWeight={b.kind === "current" ? 700 : 400}
              >
                {shortMonthLabel(b.month).split(" ")[0]}
              </text>
              {b.empty && (
                <text x={x + 28} y={BASE - 6} textAnchor="middle" fontSize="11" fill="var(--text-soft)">
                  —
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {/* Un tableau ne se réduit pas à 1 px : c'est son conteneur qui est caché (sinon la page déborde sur téléphone). */}
      <figcaption className="flow-legend tiny">
        <span data-key="income">Entrées</span>
        <span data-key="spent">Sorties</span>
        <span data-key="planned">Prévu (teinte claire, pointillé)</span>
        <span className="soft">Mois en cours en gras ; après le trait, seulement ce qui est prévu.</span>
      </figcaption>
      <div className="sr">
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Mois</th>
              <th scope="col">Entrées réelles</th>
              <th scope="col">Entrées prévues</th>
              <th scope="col">Sorties réelles</th>
              <th scope="col">Sorties prévues</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.month}>
                <th scope="row">
                  {shortMonthLabel(b.month)}
                  {b.kind === "current" ? " (en cours)" : b.kind === "ahead" ? " (prévu)" : ""}
                </th>
                {b.empty ? (
                  <td colSpan={4}>pas de données</td>
                ) : (
                  <>
                    <td>{b.kind === "ahead" ? "—" : formatCents(b.incomeCents)}</td>
                    <td>{b.kind === "past" ? "—" : formatCents(b.plannedIncomeCents)}</td>
                    <td>{b.kind === "ahead" ? "—" : formatCents(b.spentCents)}</td>
                    <td>{b.kind === "past" ? "—" : formatCents(b.plannedSpentCents)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

const CURVE_W = 700;
const CURVE_H = 180;

/**
 * Le solde jour par jour, du 1er du mois à la fin du mois suivant : trait plein jusqu'à la date du
 * solde (réel), pointillé ensuite (prévu). Le creux à venir est nommé, avec ce qui le cause.
 */
export function BalanceCurve({ projection }: { projection: Projection }) {
  const days = projection.daily;
  if (days.length < 2) return null;
  const values = days.map((d) => d.balanceCents);
  const lo = Math.min(...values, 0);
  const hi = Math.max(...values, 1);
  const x = (i: number) => Math.round((i / (days.length - 1)) * CURVE_W);
  const y = (v: number) => Math.round(10 + (1 - (v - lo) / (hi - lo || 1)) * (CURVE_H - 20));
  const split = days.findIndex((d) => d.planned);
  const realPts = days.slice(0, split < 0 ? days.length : split + 1).map((d, i) => `${x(i)},${y(d.balanceCents)}`);
  const plannedPts =
    split < 0 ? [] : days.slice(Math.max(0, split - 1)).map((d, i) => `${x(i + Math.max(0, split - 1))},${y(d.balanceCents)}`);
  const asOfIndex = Math.max(0, (split < 0 ? days.length : split) - 1);
  const last = days.at(-1)!;
  const future = days.filter((d) => d.planned);
  const trough = future.length ? future.reduce((a, b) => (b.balanceCents < a.balanceCents ? b : a)) : null;
  const causes = trough
    ? projection.next30.movements.concat(projection.rest.movements).filter((m) => m.on === trough.on && m.amountCents < 0)
    : [];
  const causeNames = [...new Set(causes.map((m) => m.label))];
  const changes = days.filter(
    (d, i) => i === 0 || i === asOfIndex || d.balanceCents !== days[i - 1]!.balanceCents || i === days.length - 1,
  );
  return (
    <figure className="balance-curve">
      <svg viewBox={`0 0 ${CURVE_W} ${CURVE_H + 24}`} width="100%" aria-hidden="true" focusable="false">
        {lo < 0 && <line x1="0" x2={CURVE_W} y1={y(0)} y2={y(0)} stroke="var(--danger-line)" strokeDasharray="2 4" />}
        <polyline points={realPts.join(" ")} fill="none" stroke={BLUE} strokeWidth="2.5" strokeLinejoin="round" />
        {plannedPts.length > 1 && (
          <polyline
            points={plannedPts.join(" ")}
            fill="none"
            stroke={BLUE}
            strokeWidth="2"
            strokeDasharray="6 5"
            strokeLinejoin="round"
            opacity="0.7"
          />
        )}
        <circle cx={x(asOfIndex)} cy={y(days[asOfIndex]!.balanceCents)} r="4" fill={BLUE} />
        <text x="0" y={CURVE_H + 20} fontSize="12" fill="var(--text-soft)">
          {formatDay(days[0]!.on)}
        </text>
        <text x={CURVE_W} y={CURVE_H + 20} fontSize="12" fill="var(--text-soft)" textAnchor="end">
          {formatDay(last.on)}
        </text>
      </svg>
      <figcaption className="stack" style={{ gap: 4 }}>
        <span className="tiny">
          <b>Au {formatDay(projection.asOf)} (réel)</b> · {formatCents(days[asOfIndex]!.balanceCents)} — <b>{formatDay(last.on)} (prévu)</b>{" "}
          · {formatCents(last.balanceCents)}
        </span>
        {trough && trough.balanceCents < days[asOfIndex]!.balanceCents && (
          <span className="tiny soft">
            Le creux du {formatDay(trough.on)} ({formatWholeCents(trough.balanceCents)})
            {causeNames.length ? ` vient de ${causeNames.join(" et ")}${causeNames.length > 1 ? " le même jour" : ""}.` : "."}
          </span>
        )}
      </figcaption>
      <details className="tiny">
        <summary>Voir les valeurs</summary>
        <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Solde jour par jour, réel puis prévu">
          <table className="table">
            <caption className="sr">Solde jour par jour, réel puis prévu</caption>
            <thead>
              <tr>
                <th scope="col">Jour</th>
                <th scope="col">Solde</th>
                <th scope="col">Nature</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((d) => (
                <tr key={d.on}>
                  <th scope="row">{formatDay(d.on)}</th>
                  <td className="mono">{formatCents(d.balanceCents)}</td>
                  <td>{d.planned ? "prévu" : "réel"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
