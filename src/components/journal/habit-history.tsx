import Link from "@/components/link";
import {
  HABIT_PERIODS,
  bedtimeValue,
  describeAutoRule,
  describeFrequency,
  describeMeasure,
  describeStreak,
  formatBedtime,
  formatMeasureValue,
  measureState,
  measureTarget,
  periodTitle,
  type HabitCell,
  type HabitMeasure,
  type HabitPeriod,
} from "@/domains/journal/format";
import type { HabitHistoryRow } from "@/domains/journal/habits";
import { ReconfirmIdentity } from "../auth/reconfirm";
import { Empty } from "../hud";
import { SwitchButtons, Switcher } from "../switcher";

/**
 * Historique des habitudes (lot 14B ; plan unique 23, maquette M4) : le titre dit la période, une
 * ligne par habitude, une case par jour (14 jours, le mois en cours) ou par mois (l'année), la série
 * en cours au bout ; puis trois graphes, avec leurs unités. Chaque case dit son état en texte — fait,
 * à moitié, pas fait, mesure absente, pas prévu, à venir — : la couleur ne porte jamais seule
 * l'information. Les trois périodes sont rendues d'un coup ; le choix se fait sans recharger.
 */
export function HabitHistory({
  views,
  period,
  today,
  healthLocked,
  asPage,
}: {
  views: Record<HabitPeriod, HabitHistoryRow[]>;
  period: HabitPeriod;
  today: string;
  /** Des minutes d'Apple Santé existent mais ne se lisent qu'après une reconfirmation. */
  healthLocked: boolean;
  asPage: boolean;
}) {
  const Title = asPage ? "h1" : "h2";
  const periods = Object.keys(HABIT_PERIODS) as HabitPeriod[];
  const any = views["14j"];
  return (
    <Switcher initial={period}>
      <div className="habit-history">
        <header className="pw-head">
          <div className="stack" style={{ gap: 2, flex: 1 }}>
            <Title id="hh-title">
              {periods.map((p) => (
                <span key={p} data-when={p}>
                  Habitudes · {periodTitle(p, today)}
                </span>
              ))}
            </Title>
            {periods.map((p) => (
              <p key={p} className="soft" data-when={p}>
                {summary(views[p])}
              </p>
            ))}
          </div>
          <SwitchButtons label="Période" options={periods.map((p) => ({ id: p, label: HABIT_PERIODS[p] }))} />
        </header>
        {any.length === 0 ? (
          <Empty>
            Aucune habitude. <Link href="/journal/habitudes">Crée-les</Link>.
          </Empty>
        ) : (
          periods.map((p) => (
            <div key={p} data-when={p} className="stack" style={{ gap: 12 }}>
              <Grid rows={views[p]} period={p} />
              <Legend period={p} measured={views[p].some((r) => r.habit.measure)} />
              <Charts rows={views[p]} period={p} healthLocked={healthLocked} />
            </div>
          ))
        )}
      </div>
    </Switcher>
  );
}

/** « 71 % tenues · meilleure série : Lecture, 12 jours · 3 jours sans mesure » : la série la plus longue DE la période. */
function summary(rows: HabitHistoryRow[]): string {
  const rates = rows.map((r) => r.stats.rate).filter((r): r is number => r !== null);
  if (!rates.length) return rows.some((r) => r.stats.absent) ? "Rien de mesuré sur la période." : "Rien de prévu sur la période.";
  const best = [...rows].sort((a, b) => b.stats.bestRun.value - a.stats.bestRun.value)[0]!;
  const absent = rows.reduce((n, r) => n + r.stats.absent, 0);
  return [
    `${Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 100)} % tenues`,
    best.stats.bestRun.value > 0 ? `meilleure série : ${best.habit.name}, ${describeStreak(best.stats.bestRun)}` : "",
    absent ? `${absent} jour${absent > 1 ? "s" : ""} sans mesure` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** D'où vient ce que la ligne sait : la saisie, Apple Santé, une règle qui coche seule, ou la coche. */
function source(row: HabitHistoryRow): string {
  const m = row.habit.measure;
  if (m) return m.kind === "minutes" && m.source === "apple_sante" ? describeMeasure(m) : `${describeMeasure(m)} · saisie`;
  return describeAutoRule(row.habit.autoRule) ?? describeFrequency(row.habit);
}

const MARK: Partial<Record<HabitCell["state"], string>> = { done: "✓", partial: "½", absent: "?" };

function Grid({ rows, period }: { rows: HabitHistoryRow[]; period: HabitPeriod }) {
  // Un mois de cases défile sur téléphone : le cadre se prend au clavier (recette du plan unique 45, axe).
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={`Grille des habitudes, ${HABIT_PERIODS[period].toLowerCase()}`}>
      <table className="habit-grid" data-period={period}>
        <caption className="sr">Habitudes, {HABIT_PERIODS[period].toLowerCase()}</caption>
        <thead>
          <tr>
            <th scope="col">Habitude</th>
            {rows[0]!.cells.map((c, i) => (
              <th key={i} scope="col" className="tiny">
                {c.label}
              </th>
            ))}
            <th scope="col" className="tiny">
              Série
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.habit.id}>
              <th scope="row">
                <span>{r.habit.name}</span>
                <span className="tiny soft">{source(r)}</span>
              </th>
              {r.cells.map((c, i) => (
                <td key={i} data-state={c.state} title={c.title}>
                  {c.rate !== null ? (
                    <span aria-hidden="true">{Math.round(c.rate * 100)}</span>
                  ) : MARK[c.state] ? (
                    <span aria-hidden="true">{MARK[c.state]}</span>
                  ) : null}
                  <span className="sr">{c.title}</span>
                </td>
              ))}
              <td className="mono">{r.streak.value ? describeStreak(r.streak) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Legend({ period, measured }: { period: HabitPeriod; measured: boolean }) {
  const year = period === "annee";
  return (
    <p className="habit-legend tiny">
      <span data-state="done">{year ? "Deux tiers des jours ou plus" : "Fait"}</span>
      <span data-state="partial">{year ? "Entre un et deux tiers" : "À moitié (une partie de la cible)"}</span>
      <span data-state="missed">{year ? "Moins d'un tiers" : "Pas fait (ou 0 mesuré)"}</span>
      {measured && <span data-state="absent">Mesure absente (rien de noté)</span>}
      <span data-state="off">Pas prévu</span>
      {period === "mois" && <span data-state="upcoming">À venir</span>}
    </p>
  );
}

const CHART_UNIT: Record<HabitPeriod, string> = { "14j": "jour", mois: "jour", annee: "mois" };
const UNIT_TITLE: Record<HabitMeasure["kind"], string> = {
  pages: "pages par",
  minutes: "minutes par",
  bedtime: "heure du dernier écran, par",
};

/**
 * Trois graphes principaux (maquette M4) : les habitudes mesurées d'abord — leurs valeurs, leur
 * moyenne et la cible tenue, en pages, minutes ou heure —, puis la part tenue des autres. Les
 * nombres sont ceux de la grille ; le dessin n'en est qu'un appoint.
 */
function Charts({ rows, period, healthLocked }: { rows: HabitHistoryRow[]; period: HabitPeriod; healthLocked: boolean }) {
  const chosen = [...rows.filter((r) => r.habit.measure), ...rows.filter((r) => !r.habit.measure)].slice(0, 3);
  return (
    <ul className="habit-charts" aria-label={`Habitudes en graphes, ${HABIT_PERIODS[period].toLowerCase()}`}>
      {chosen.map((r) =>
        r.habit.measure ? (
          <MeasureChart key={r.habit.id} row={r} measure={r.habit.measure} period={period} healthLocked={healthLocked} />
        ) : (
          <RateChart key={r.habit.id} row={r} period={period} />
        ),
      )}
    </ul>
  );
}

const WIDTH = 280;

function MeasureChart({
  row,
  measure,
  period,
  healthLocked,
}: {
  row: HabitHistoryRow;
  measure: HabitMeasure;
  period: HabitPeriod;
  healthLocked: boolean;
}) {
  const s = row.stats;
  const locked = healthLocked && measure.kind === "minutes" && measure.source === "apple_sante";
  const target = measureTarget(measure);
  // L'heure se lit de 21 h à 2 h du matin ; les quantités de zéro à une fois et demie la cible (ou au plus haut mesuré).
  const [low, high] = measure.kind === "bedtime" ? [21 * 60, 26 * 60] : [0, Math.max(target * 1.5, ...row.cells.map((c) => c.value ?? 0))];
  const height = (v: number) => Math.max(3, Math.round(((Math.min(Math.max(v, low), high) - low) / (high - low)) * 44));
  const slot = WIDTH / Math.max(1, row.cells.length);
  const bar = Math.max(3, Math.min(14, slot - 3));
  const targetY = 46 - height(target);
  const unit = period === "annee" ? "moyenne du mois" : "jour";
  return (
    <li>
      <span className="tiny soft">
        {row.habit.name} · {UNIT_TITLE[measure.kind]} {CHART_UNIT[period]}
      </span>
      <strong>{locked ? "Masqué" : s.average === null ? "—" : `${formatMeasureValue(measure, s.average)} en moyenne`}</strong>
      <svg viewBox={`0 0 ${WIDTH} 48`} width="100%" height="48" aria-hidden="true" focusable="false">
        <line x1="0" x2={WIDTH} y1={targetY} y2={targetY} stroke="var(--border-strong)" strokeDasharray="3 3" />
        {row.cells.map((c, i) => {
          if (c.value === null) {
            // Sans mesure : un trait au ras, pour qu'un jour vide ne passe pas pour un zéro.
            return c.state === "upcoming" || c.state === "off" ? null : (
              <rect key={i} x={i * slot + (slot - bar) / 2} y={44} width={bar} height={2} rx="1" fill="var(--border)" />
            );
          }
          const state = measureState(measure, c.value);
          const fill =
            measure.kind === "bedtime"
              ? state === "done"
                ? "var(--success)"
                : "var(--warn-line)"
              : state === "done"
                ? "var(--success)"
                : state === "partial"
                  ? "var(--accent-line)"
                  : "var(--panel-raised)";
          const h = height(c.value);
          return <rect key={i} x={i * slot + (slot - bar) / 2} y={46 - h} width={bar} height={h} rx="2" fill={fill} />;
        })}
      </svg>
      <span className="tiny">
        {locked
          ? "Les minutes d'Apple Santé s'affichent après une reconfirmation."
          : s.measured
            ? held(measure, s.met, s.measured)
            : "Rien de mesuré sur la période"}
        {s.absent ? ` · ${s.absent} jour${s.absent > 1 ? "s" : ""} sans mesure` : ""} · une barre par {unit}
      </span>
      {locked && <ReconfirmIdentity label="Voir les minutes" />}
    </li>
  );
}

/** « Cible de 10 pages tenue 3 jours sur 4 mesurés », « Avant 23 h 00 : 2 soirs sur 3 mesurés ». */
function held(measure: HabitMeasure, met: number, measured: number): string {
  const of = `sur ${measured} mesuré${measured > 1 ? "s" : ""}`;
  if (measure.kind === "bedtime") return `Avant ${formatBedtime(bedtimeValue(measure.target))} : ${met} soir${met > 1 ? "s" : ""} ${of}`;
  const target = measure.kind === "pages" ? `${measure.target} page${measure.target > 1 ? "s" : ""}` : `${measure.target} min`;
  return `Cible de ${target} tenue ${met} jour${met > 1 ? "s" : ""} ${of}`;
}

function RateChart({ row, period }: { row: HabitHistoryRow; period: HabitPeriod }) {
  const values = row.cells.map((c) =>
    c.state === "off" || c.state === "upcoming" || c.state === "absent"
      ? null
      : (c.rate ?? (c.state === "done" ? 1 : c.state === "partial" ? 0.5 : 0)),
  );
  const slot = WIDTH / Math.max(1, values.length);
  const bar = Math.max(3, Math.min(14, slot - 3));
  return (
    <li>
      <span className="tiny soft">{row.habit.name} · part tenue</span>
      <strong>{row.rate === null ? "—" : `${Math.round(row.rate * 100)} % tenue`}</strong>
      <svg viewBox={`0 0 ${WIDTH} 48`} width="100%" height="48" aria-hidden="true" focusable="false">
        {values.map((v, i) => {
          const h = v === null ? 2 : Math.max(3, Math.round(v * 44));
          const fill = v === null ? "var(--border)" : v >= 2 / 3 ? "var(--success)" : v > 0 ? "var(--accent-line)" : "var(--panel-raised)";
          return <rect key={i} x={i * slot + (slot - bar) / 2} y={46 - h} width={bar} height={h} rx="2" fill={fill} />;
        })}
      </svg>
      <span className="tiny">
        {row.stats.bestRun.value ? `Meilleure série : ${describeStreak(row.stats.bestRun)}` : "Pas de série sur la période"} · une barre par{" "}
        {CHART_UNIT[period]}
      </span>
    </li>
  );
}
