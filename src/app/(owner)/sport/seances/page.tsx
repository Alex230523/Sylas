import { AddMenu } from "@/components/add-menu";
import Link from "@/components/link";
import { SportOverviewTabs } from "@/components/sport/sub-tabs";
import { formatDay, formatTime } from "@/components/format";
import { Empty } from "@/components/hud";
import { WorkoutForm } from "@/components/sport/workout-forms";
import { addDays, localDate, localTime } from "@/lib/time";
import { formatDistance, formatDuration, formatPace, SPORT_IDS, SPORTS, sportLabel } from "@/domains/sport/format";
import { listRoutines } from "@/domains/sport/plan";
import { listWorkouts, workoutFilterSchema } from "@/domains/sport/workouts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Séances" };

const SOURCE_LABELS = {
  apple_health: "Apple Santé",
  basic_fit: "Arrivée à la salle",
  manual: "Saisie",
  strava_archive: "Strava",
  file: "Fichier",
} as const;

/**
 * Journal de toutes les séances (lot 5) : filtres par sport et par période,
 * séance saisie à la main. Les séances d'Apple Santé arrivent seules.
 */
export default async function WorkoutsPage({ searchParams }: { searchParams: Promise<{ sport?: string; du?: string; au?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const params = await searchParams;
  const today = localDate();
  const filter = workoutFilterSchema.parse({ sport: params.sport, from: params.du ?? addDays(today, -89), to: params.au ?? today });
  const [workouts, routines] = await Promise.all([listWorkouts(pool, { ...filter, limit: 300 }), listRoutines(pool)]);
  const sports = SPORT_IDS.map((id) => ({ id, label: SPORTS[id].label }));

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Séances</h1>
          <p className="page-intro">Toutes tes séances, les plus récentes d&apos;abord. Ouvre une séance pour la corriger ou la relier.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter une séance",
              title: "Ajouter une séance",
              wide: true,
              content: (
                <WorkoutForm
                  sports={sports}
                  routines={routines.map((r) => ({ id: r.id, label: r.name }))}
                  today={today}
                  now={localTime(new Date())}
                />
              ),
            },
          ]}
        />
      </div>

      <SportOverviewTabs current="journal" />

      <form className="cluster" style={{ alignItems: "flex-end" }} method="get" aria-label="Filtrer les séances">
        <label className="field">
          <span>Sport</span>
          <select className="select" name="sport" defaultValue={filter.sport ?? ""}>
            <option value="">Tous</option>
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Du</span>
          <input className="input mono" type="date" name="du" defaultValue={filter.from} />
        </label>
        <label className="field">
          <span>Au</span>
          <input className="input mono" type="date" name="au" defaultValue={filter.to} />
        </label>
        <button type="submit" className="btn">
          Filtrer
        </button>
      </form>

      <section className="panel" aria-labelledby="t-liste">
        <h2 id="t-liste" className="lbl">
          <span>Journal</span>
          <b>{workouts.length}</b>
        </h2>
        {workouts.length === 0 ? (
          <Empty>Aucune séance sur cette période.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr">Séances</caption>
              <thead>
                <tr>
                  <th scope="col">Séance</th>
                  <th scope="col" className="wide-only">
                    Jour
                  </th>
                  <th scope="col" className="num">
                    Durée
                  </th>
                  <th scope="col" className="num wide-only">
                    Distance
                  </th>
                  <th scope="col" className="wide-only">
                    Source
                  </th>
                </tr>
              </thead>
              <tbody>
                {workouts.map((w) => (
                  <tr key={w.id}>
                    <td>
                      <Link href={`/sport/seances/${w.id}`}>{w.title}</Link>
                      {w.status === "pending" && <span className="tiny warn"> · à confirmer</span>}
                      {w.light && <span className="tiny muted"> · allégée</span>}
                      <div className="tiny muted narrow-only">
                        {formatDay(localDate(w.startedAt))} {formatTime(w.startedAt)}
                        {w.distanceM ? ` · ${formatDistance(w.distanceM)}` : ""}
                      </div>
                    </td>
                    <td className="mono tiny wide-only">
                      {formatDay(localDate(w.startedAt))} {localTime(w.startedAt)}
                    </td>
                    <td className="num mono tiny">{formatDuration(w.durationSeconds)}</td>
                    <td className="num mono tiny wide-only">
                      {w.distanceM ? formatDistance(w.distanceM) : "—"}
                      {formatPace(w.sport, w.durationSeconds, w.distanceM) && (
                        <div className="muted">{formatPace(w.sport, w.durationSeconds, w.distanceM)}</div>
                      )}
                    </td>
                    <td className="tiny muted wide-only">
                      {SOURCE_LABELS[w.source]} · {sportLabel(w.sport)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
