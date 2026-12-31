import type { CSSProperties } from "react";
import { SportOverviewTabs } from "@/components/sport/sub-tabs";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { getSportSettings } from "@/domains/sport/plan";
import { GoalActions, GoalForm } from "@/components/sport/progress-editors";
import { VolumeChart } from "@/components/sport/volume-chart";
import { localDate } from "@/lib/time";
import { formatDuration, formatInteger, formatKm, SPORT_IDS, SPORTS, sportLabel } from "@/domains/sport/format";
import { listGoals, listMedals } from "@/domains/sport/goals";
import {
  activeWeekStreak,
  computeRecords,
  formatGoalValue,
  formatRaceTime,
  raceTimeText,
  GOAL_METRIC_LABELS,
  nextMedals,
  sportTotals,
  weeklyVolume,
} from "@/domains/sport/progress";
import { workoutFacts } from "@/domains/sport/workouts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Progrès" };

const STATE_LABELS = {
  achieved: "atteint",
  ahead: "en avance",
  behind: "en retard",
  ended: "terminé, pas atteint",
  upcoming: "pas encore commencé",
} as const;

/**
 * Progrès (lot 5) : volume par semaine, totaux de l'année, objectifs,
 * records et médailles. Tout est CALCULÉ depuis les séances faites : retirer
 * une séance corrige tout.
 */
export default async function ProgressPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const year = today.slice(0, 4);
  const facts = await workoutFacts(pool);
  const [goals, medals, settings] = await Promise.all([listGoals(pool, today, facts), listMedals(pool), getSportSettings(pool)]);
  const weeks = weeklyVolume(facts, today, 12);
  const yearFacts = facts.filter((f) => f.day.startsWith(year));
  const bySport = SPORT_IDS.map((sport) => {
    const list = yearFacts.filter((f) => f.sport === sport);
    return {
      sport,
      sessions: list.length,
      seconds: list.reduce((s, f) => s + (f.durationSeconds ?? 0), 0),
      km: list.reduce((s, f) => s + (f.distanceM ?? 0), 0) / 1000,
    };
  }).filter((s) => s.sessions > 0);
  const records = computeRecords(facts);
  const totals = sportTotals(facts);
  const upcoming = nextMedals(totals);
  const streak = activeWeekStreak(facts, today);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Progrès</h1>
        <p className="page-intro">
          {formatInteger(facts.length)} séance{facts.length > 1 ? "s" : ""} au journal
          {streak > 0 ? `, ${streak} semaine${streak > 1 ? "s" : ""} active${streak > 1 ? "s" : ""} d'affilée` : ""}. Objectifs, records et
          médailles se calculent depuis tes séances.
        </p>
      </div>
      <SportOverviewTabs current="progres" />
      <div className="g">
        <Panel id="volume" title="Temps d'entraînement par semaine" span={8}>
          {facts.length === 0 ? (
            <Empty>Pas encore de séance : le graphique se remplira avec Apple Santé.</Empty>
          ) : (
            <VolumeChart weeks={weeks} label="Temps d'entraînement des 12 dernières semaines" />
          )}
        </Panel>
        <Panel id="annee" title={`En ${year}`} span={4}>
          {bySport.length === 0 ? (
            <Empty>Aucune séance cette année.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {bySport.map((s) => (
                <li key={s.sport} className="row">
                  <span>{sportLabel(s.sport)}</span>
                  <span className="mono tiny">
                    {s.sessions} · {formatDuration(s.seconds)}
                    {s.km >= 0.1 && SPORTS[s.sport].distance ? ` · ${formatKm(s.km)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="objectifs" title="Objectifs" span={12} aside={<b>{goals.filter((g) => g.status === "active").length} en cours</b>}>
          <div className="stack">
            {goals.length === 0 && <Empty>Aucun objectif pour l&apos;instant.</Empty>}
            {goals.length > 0 && (
              <ul className="list" style={{ gap: 14 }}>
                {goals.map((g) => (
                  <li key={g.id} className="stack" style={{ gap: 4 }}>
                    <div className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                      <span>
                        <Link href={`/sport/objectifs/${g.id}`}>{g.title}</Link>
                        <span className="tiny muted">
                          {" "}
                          {g.eventName ? `· ${g.eventName} ` : ""}· {g.sport ? sportLabel(g.sport) : "tous les sports"}
                          {g.status === "achieved" && (g.resultConfirmedAt ? " · confirmé ✓" : " · atteint ✓")}
                          {g.status === "abandoned" && " · abandonné"}
                          {g.trophyId && " · au Hall of Fame"}
                        </span>
                      </span>
                      <GoalActions id={g.id} title={g.title} status={g.status} />
                    </div>
                    {g.progress && g.metric && (
                      <>
                        <div className="bar" role="img" aria-label={`${Math.round(g.progress.ratio * 100)} % atteint`}>
                          <span style={{ "--value": `${Math.round(g.progress.ratio * 100)}%` } as CSSProperties} />
                        </div>
                        <p className="tiny soft">
                          {formatGoalValue(g.metric, g.progress.value)} / {formatGoalValue(g.metric, g.progress.target)}{" "}
                          {GOAL_METRIC_LABELS[g.metric]} · du {formatDay(g.startsOn!)} au {formatDay(g.endsOn!)}
                          {g.status === "active" && ` · ${STATE_LABELS[g.progress.state]}`}
                          {g.status === "active" && g.progress.state !== "achieved" && g.progress.state !== "upcoming"
                            ? ` (attendu à ce jour : ${formatGoalValue(g.metric, g.progress.expected)})`
                            : ""}
                        </p>
                      </>
                    )}
                    {g.kind === "race" && (
                      <p className="tiny soft">
                        {formatKm((g.raceDistanceM ?? 0) / 1000)} le {formatDay(g.raceOn!)}
                        {g.raceTargetSeconds
                          ? ` · visé ${g.raceDistanceM ? raceTimeText(g.raceDistanceM, g.raceTargetSeconds, settings.timeDisplay) : formatDuration(g.raceTargetSeconds)}`
                          : ""}
                        {g.resultSeconds
                          ? ` · temps officiel ${g.raceDistanceM ? raceTimeText(g.raceDistanceM, g.resultSeconds, settings.timeDisplay) : formatRaceTime(g.resultSeconds)}`
                          : g.result
                            ? ` · réalisé en ${formatDuration(g.result.durationSeconds)}`
                            : g.countdown && g.daysLeft !== null && g.daysLeft >= 0
                              ? ` · ${g.countdown.label}`
                              : " · pas de séance trouvée ce jour-là"}
                        {g.steps.length > 0 && ` · étapes ${g.steps.filter((s) => s.state === "reached").length}/${g.steps.length}`}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <details>
              <summary className="tiny">Ajouter un objectif</summary>
              <div style={{ marginTop: 8 }}>
                <GoalForm sports={SPORT_IDS.map((s) => ({ id: s, label: SPORTS[s].label }))} today={today} yearEnd={`${year}-12-31`} />
              </div>
            </details>
          </div>
        </Panel>

        <Panel id="records" title="Records" span={6}>
          {records.length === 0 ? (
            <Empty>Les records arrivent avec les séances.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {records.map((r) => (
                <li key={`${r.kind}-${r.sport ?? "tous"}`} className="row">
                  {/* Le lien seul dans sa ligne : au milieu d'un texte, il devrait se distinguer autrement que par sa couleur. */}
                  <Link href={`/sport/seances/${r.itemId}`}>{r.label}</Link>
                  <span className="mono tiny">
                    {r.value} · {formatDay(r.day)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="medailles" title="Médailles" span={6} aside={<b>{medals.length}</b>}>
          <div className="stack">
            {medals.length === 0 ? (
              <Empty>Aucune médaille pour l&apos;instant : la première vient à 10 séances.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {medals.map((m) => (
                  <li key={m.code} className="row">
                    <span>
                      <span className="acc" aria-hidden="true">
                        ◆{" "}
                      </span>
                      {m.label}
                    </span>
                    <span className="mono tiny muted">{formatDay(localDate(m.earnedAt))}</span>
                  </li>
                ))}
              </ul>
            )}
            {upcoming.length > 0 && (
              <details>
                <summary className="tiny">Prochaines médailles</summary>
                <ul className="list" style={{ gap: 4, marginTop: 8 }}>
                  {upcoming.map((m) => (
                    <li key={m.family} className="row tiny">
                      <span>{m.label}</span>
                      <span className="mono muted">
                        encore {m.family === "seances" || m.family === "salle" ? formatInteger(m.remaining) : formatKm(m.remaining)}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
