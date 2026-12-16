import Link from "next/link";
import { HABIT_PERIODS, describeFrequency, describeStreak, type HabitCell, type HabitPeriod } from "@/domains/journal/format";
import type { Habit } from "@/domains/journal/habits";
import { Empty } from "../hud";
import { SwitchButtons, Switcher } from "../switcher";

const STATE_TEXT: Record<HabitCell["state"], string> = { done: "fait", partial: "à moitié", missed: "pas fait", off: "pas prévu" };

/**
 * Historique des habitudes (lot 14B) : une ligne par habitude, une case par
 * jour (14 jours, un mois) ou par mois (l'année), la série en cours au bout.
 * Les trois périodes sont rendues d'un coup ; le choix se fait sans
 * recharger. Rendu tel quel dans la page `/journal/historique` et dans la
 * fenêtre ouverte depuis Aujourd'hui. Chaque case dit son état en texte : la couleur
 * ne porte jamais seule l'information.
 */
type Row = { habit: Habit; cells: HabitCell[]; streak: { value: number; unit: "jours" | "semaines" }; rate: number | null };

export function HabitHistory({ views, period, asPage }: { views: Record<HabitPeriod, Row[]>; period: HabitPeriod; asPage: boolean }) {
  const Title = asPage ? "h1" : "h2";
  const periods = Object.keys(HABIT_PERIODS) as HabitPeriod[];
  const any = views["14j"];
  const best = [...any].sort((a, b) => b.streak.value - a.streak.value)[0];
  return (
    <Switcher initial={period}>
      <div className="habit-history">
        <header className="pw-head">
          <div className="stack" style={{ gap: 2, flex: 1 }}>
            <Title id="hh-title">Historique des habitudes</Title>
            {periods.map((p) => (
              <p key={p} className="soft" data-when={p}>
                {summary(views[p])}
                {best && best.streak.value > 0 ? ` · meilleure série : ${best.habit.name}, ${describeStreak(best.streak)}` : ""}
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
              <Legend period={p} />
            </div>
          ))
        )}
      </div>
    </Switcher>
  );
}

function summary(rows: Row[]): string {
  const rates = rows.map((r) => r.rate).filter((r): r is number => r !== null);
  return rates.length ? `${Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 100)} % tenues` : "Rien de prévu sur la période.";
}

function Grid({ rows, period }: { rows: Row[]; period: HabitPeriod }) {
  return (
    <div className="table-wrap">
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
                <span className="tiny soft">{describeFrequency(r.habit)}</span>
              </th>
              {r.cells.map((c, i) => (
                <td key={i} data-state={c.state} title={c.title}>
                  {c.rate !== null ? (
                    <span aria-hidden="true">{Math.round(c.rate * 100)}</span>
                  ) : c.state === "done" ? (
                    <span aria-hidden="true">✓</span>
                  ) : null}
                  <span className="sr">
                    {c.label} : {c.rate !== null ? `${Math.round(c.rate * 100)} %` : STATE_TEXT[c.state]}
                  </span>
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

function Legend({ period }: { period: HabitPeriod }) {
  return (
    <p className="habit-legend tiny">
      <span data-state="done">{period === "annee" ? "Deux tiers des jours ou plus" : "Fait"}</span>
      {period === "annee" && <span data-state="partial">Entre un et deux tiers</span>}
      <span data-state="missed">{period === "annee" ? "Moins d'un tiers" : "Pas fait"}</span>
      <span data-state="off">Pas prévu</span>
    </p>
  );
}
