"use client";

import Link from "next/link";
import { useState } from "react";
import { SPORT_PERIOD_LABELS, SPORT_PERIODS, type SportBucket, type SportPeriod, type SportSeries } from "@/lib/today";

const VIEWS = [
  { id: "sessions", label: "Séances" },
  { id: "run", label: "Course" },
  { id: "forme", label: "Forme" },
] as const;
type View = (typeof VIEWS)[number]["id"];

const PERIOD_CAPTION: Record<SportPeriod, string> = {
  semaine: "les huit dernières semaines",
  mois: "les douze derniers mois",
  annee: "les cinq dernières années",
};

const number = (n: number) => n.toLocaleString("fr-BE", { maximumFractionDigits: 1 });

/**
 * Les vues du bloc « Santé et sport » (maquette du 15 décembre) : séances,
 * course, forme du jour ; par semaine, mois ou année. Les mesures de santé
 * chiffrées (poids, pouls, VO2 max) restent dans la zone santé, derrière la
 * reconnexion (ADR 0024) : la vue « Forme » n'en montre qu'un niveau, sans chiffre.
 */
export function SportViews({
  series,
  forme,
  healthOn,
}: {
  series: Record<SportPeriod, SportSeries>;
  forme: { label: string; detail: string } | null;
  healthOn: boolean;
}) {
  const [view, setView] = useState<View>("sessions");
  const [period, setPeriod] = useState<SportPeriod>("semaine");
  const current = series[period];
  const buckets = view === "run" ? current.runKm : current.sessions;
  const unit = view === "run" ? " km" : "";
  const total = buckets.reduce((n, b) => n + b.value, 0);
  const active = buckets.filter((b) => b.value > 0).length;
  const best = buckets.reduce<SportBucket | null>((top, b) => (b.value > (top?.value ?? 0) ? b : top), null);
  const per = period === "semaine" ? "semaine" : period === "mois" ? "mois" : "an";

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="sport-controls">
        <div role="group" aria-label="Vue" className="segmented">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        {view !== "forme" && (
          <div role="group" aria-label="Période" className="segmented">
            {SPORT_PERIODS.map((p) => (
              <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>
                {SPORT_PERIOD_LABELS[p]}
              </button>
            ))}
          </div>
        )}
      </div>

      {view === "forme" ? (
        <div className="stack" style={{ gap: 6 }}>
          <p>
            <strong>{forme?.label ?? "Pas de mesure ce matin"}</strong>
            {forme?.detail ? ` : ${forme.detail}` : ""}
          </p>
          <p className="tiny soft">
            D&apos;après ta nuit, ta récupération et ton pouls au repos, sans aucun chiffre ici.
            {healthOn && (
              <>
                {" "}
                Le détail (poids, pouls, sommeil, VO2 max) est dans la <Link href="/sante/mesures">zone santé</Link>, après reconfirmation.
              </>
            )}
          </p>
        </div>
      ) : (
        <>
          <SportBars
            buckets={buckets}
            unit={unit}
            caption={`${view === "run" ? "Kilomètres courus" : "Séances"} par ${per}, ${PERIOD_CAPTION[period]} (en foncé : en cours)`}
          />
          <dl className="kpis">
            <div>
              <dt>Total</dt>
              <dd>
                {number(total)}
                {unit}
              </dd>
            </div>
            <div>
              <dt>Moyenne par {per}</dt>
              <dd>
                {number(total / buckets.length)}
                {unit}
              </dd>
            </div>
            <div>
              <dt>{best ? `Record : ${best.label}` : "Record"}</dt>
              <dd>
                {best ? number(best.value) : "—"}
                {best ? unit : ""}
              </dd>
            </div>
            <div>
              <dt>{per === "semaine" ? "Semaines" : per === "mois" ? "Mois" : "Années"} actives</dt>
              <dd>
                {active} / {buckets.length}
              </dd>
            </div>
          </dl>
        </>
      )}
    </div>
  );
}

/** Barres d'une seule série : une couleur, la valeur au-dessus, et le même tableau pour un lecteur d'écran. */
function SportBars({ buckets, unit, caption }: { buckets: SportBucket[]; unit: string; caption: string }) {
  const max = Math.max(1, ...buckets.map((b) => b.value));
  const width = 480;
  const height = 110;
  const slot = width / buckets.length;
  const bar = Math.min(30, slot - 10);
  return (
    <figure className="sport-weeks">
      <figcaption className="tiny soft">{caption}</figcaption>
      <svg viewBox={`0 0 ${width} ${height + 18}`} style={{ width: "100%", maxWidth: 560 }} aria-hidden="true" focusable="false">
        <line x1="0" y1={height} x2={width} y2={height} stroke="var(--border)" />
        {buckets.map((b, i) => {
          const h = b.value === 0 ? 0 : Math.max(4, Math.round((b.value / max) * (height - 20)));
          const x = i * slot + (slot - bar) / 2;
          const last = i === buckets.length - 1;
          return (
            <g key={b.key}>
              {h > 0 && <rect x={x} y={height - h} width={bar} height={h} rx="4" fill={last ? "var(--accent)" : "var(--accent-line)"} />}
              <text x={x + bar / 2} y={height - h - 4} textAnchor="middle" fontSize="11" fill="var(--text)">
                {number(b.value)}
              </text>
              <text x={x + bar / 2} y={height + 14} textAnchor="middle" fontSize="10" fill="var(--muted)">
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>
      {/* Le tableau dans un bloc masqué : un tableau ne se laisse pas réduire à 1 px, il élargissait la page sur téléphone. */}
      <div className="sr">
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Période</th>
              <th scope="col">Valeur</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.key}>
                <td>{b.label}</td>
                <td>
                  {number(b.value)}
                  {unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
