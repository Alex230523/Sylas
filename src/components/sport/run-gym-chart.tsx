import type { WeekRunGym } from "@/domains/sport/progress";
import { formatDay } from "@/components/format";

const RUN_MAX_PX = 104;
const GYM_MAX_PX = 44;
/** Sous cette hauteur, le chiffre ne tient pas dans la barre : il se lit au-dessus. */
const LABEL_MIN_PX = 18;

const km = (value: number) => value.toLocaleString("fr-BE", { maximumFractionDigits: 1 });

/**
 * « Volume des 12 dernières semaines » de la page Sport (maquette validée par Alex le 24/12, qui a
 * demandé les chiffres DANS les barres) : par semaine, les kilomètres de course posés sur les séances
 * de salle. Les deux mesures ont chacune leur échelle : c'est pourquoi chaque barre porte son chiffre.
 * Le graphique est une image pour un lecteur d'écran (son résumé en `aria-label`), et les mêmes
 * valeurs sont dans le tableau « Voir les valeurs ».
 */
export function RunGymChart({ weeks }: { weeks: WeekRunGym[] }) {
  const maxKm = Math.max(...weeks.map((w) => w.runKm), 0);
  const maxGym = Math.max(...weeks.map((w) => w.gymSessions), 0);
  const totalKm = Math.round(weeks.reduce((s, w) => s + w.runKm, 0) * 10) / 10;
  const totalGym = weeks.reduce((s, w) => s + w.gymSessions, 0);
  if (totalKm === 0 && totalGym === 0) return <p className="soft">Pas encore de course ni de salle sur ces {weeks.length} semaines.</p>;
  return (
    <div className="run-gym">
      <p className="run-gym-legend tiny" aria-hidden="true">
        <span data-serie="run">km de course</span>
        <span data-serie="gym">séances de salle</span>
      </p>
      <div
        className="run-gym-bars"
        role="img"
        aria-label={`${km(totalKm)} kilomètres de course et ${totalGym} séance${totalGym > 1 ? "s" : ""} de salle sur ${weeks.length} semaines. Le détail est dans « Voir les valeurs ».`}
      >
        {weeks.map((w) => {
          const runPx = maxKm > 0 && w.runKm > 0 ? Math.max(6, Math.round((w.runKm / maxKm) * RUN_MAX_PX)) : 0;
          const gymPx = maxGym > 0 && w.gymSessions > 0 ? Math.max(LABEL_MIN_PX, Math.round((w.gymSessions / maxGym) * GYM_MAX_PX)) : 0;
          return (
            <div key={w.weekStart} className="run-gym-week" data-current={w.current || undefined}>
              <div className="run-gym-stack">
                {runPx > 0 && (
                  <span className="run-gym-bar" data-serie="run" data-small={runPx < LABEL_MIN_PX || undefined} style={{ height: runPx }}>
                    <span className="mono">{km(w.runKm)}</span>
                  </span>
                )}
                {gymPx > 0 && (
                  <span className="run-gym-bar" data-serie="gym" style={{ height: gymPx }}>
                    <span className="mono">{w.gymSessions}</span>
                  </span>
                )}
              </div>
              <span className="run-gym-label">S{w.week}</span>
            </div>
          );
        })}
      </div>
      <details className="run-gym-values">
        <summary className="tiny">Voir les valeurs</summary>
        <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Valeurs du graphique">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Semaine</th>
                <th scope="col">Course</th>
                <th scope="col">Salle</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.weekStart}>
                  <th scope="row">
                    S{w.week} · du {formatDay(w.weekStart)}
                    {w.current ? " (en cours)" : ""}
                  </th>
                  <td className="mono">{km(w.runKm)} km</td>
                  <td className="mono">
                    {w.gymSessions} séance{w.gymSessions > 1 ? "s" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
