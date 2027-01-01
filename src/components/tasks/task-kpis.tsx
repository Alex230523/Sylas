import { formatMinutes } from "../format";
import type { TaskKpis } from "@/domains/tasks/tasks";

/**
 * Les chiffres des tâches : ce qui reste, ce qui est fait, et le temps par
 * projet (estimations des tâches qui en ont une). Une tâche sans durée compte
 * dans les nombres, pas dans les heures : le tableau le dit plutôt que d'inventer.
 */
export function TaskKpisPanel({ kpis }: { kpis: TaskKpis }) {
  return (
    <section className="panel" aria-labelledby="t-kpis">
      <h2 id="t-kpis" className="lbl">
        <span>Chiffres</span>
      </h2>
      <dl className="kpis">
        <div>
          <dt>À faire</dt>
          <dd>{kpis.open}</dd>
        </div>
        <div>
          <dt>En retard</dt>
          <dd data-tone={kpis.overdue > 0 ? "critical" : undefined}>{kpis.overdue}</dd>
        </div>
        <div>
          <dt>Faites cette semaine</dt>
          <dd>{kpis.doneWeek}</dd>
        </div>
        <div>
          <dt>Faites ce mois</dt>
          <dd>{kpis.doneMonth}</dd>
        </div>
        <div>
          <dt>Temps restant estimé</dt>
          <dd>{kpis.minutesOpen ? formatMinutes(kpis.minutesOpen) : "—"}</dd>
        </div>
      </dl>
      {kpis.projects.length > 0 && (
        <details className="kpis-projects">
          <summary>Par projet</summary>
          <div
            className="table-wrap"
            tabIndex={0}
            role="group"
            aria-label="Tableau : Tâches et temps par projet (30 derniers jours pour ce qui est fait)"
          >
            <table className="table">
              <caption className="sr">Tâches et temps par projet (30 derniers jours pour ce qui est fait)</caption>
              <thead>
                <tr>
                  <th scope="col">Projet</th>
                  <th scope="col" className="num">
                    À faire
                  </th>
                  <th scope="col" className="num">
                    Temps restant
                  </th>
                  <th scope="col" className="num">
                    Faites (30 j)
                  </th>
                  <th scope="col" className="num">
                    Temps passé (30 j)
                  </th>
                </tr>
              </thead>
              <tbody>
                {kpis.projects.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{p.title}</th>
                    <td className="num">{p.open}</td>
                    <td className="num">{p.minutesOpen ? formatMinutes(p.minutesOpen) : "—"}</td>
                    <td className="num">{p.done30}</td>
                    <td className="num">{p.minutesDone30 ? formatMinutes(p.minutesDone30) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
