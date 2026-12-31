import { exerciseLabel, formatPrescription, supersetPartner } from "@/domains/sport/exercises";
import { RunGymChart } from "@/components/sport/run-gym-chart";
import { SportOverviewTabs } from "@/components/sport/sub-tabs";
import { recentRecords, weeklyRunGym } from "@/domains/sport/progress";
import { SportWeekSummary } from "@/components/today/sport-week";
import { sportWeek } from "@/lib/today";
import type { CSSProperties } from "react";
import Link from "@/components/link";
import { formatAgo, formatDay, formatTime } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { MuscleMap } from "@/components/sport/muscle-map";
import { ConfirmAllPending, PendingWorkoutActions } from "@/components/sport/workout-forms";
import { spokenMinutes } from "@/domains/sport/checkins";
import { visitEstimates } from "@/domains/sport/workouts";
import { OverviewPanel } from "@/components/sport/overview-panel";
import { overview, parsePeriod } from "@/domains/sport/overview";
import { addDays, localDate, startOfWeek } from "@/lib/time";
import { stravaStatus } from "@/connectors/sport-accounts";
import { listReceipts } from "@/domains/sport/apple-health";
import { formatDistance, formatDuration, formatInteger } from "@/domains/sport/format";
import { GoalHallProposals } from "@/components/sport/goal-hall-proposal";
import { hallProposal, listGoals } from "@/domains/sport/goals";
import { formatGoalValue, GOAL_METRIC_LABELS } from "@/domains/sport/progress";
import { DEFAULT_LIGHT_SESSION, READINESS_LABELS, READINESS_REASON_LABELS, readinessSuggestsLight } from "@/domains/sport/readiness";
import { getReadiness } from "@/domains/sport/readiness-store";
import { todaySuggestion } from "@/domains/sport/sets";
import { upcomingPlanned } from "@/domains/sport/planning";
import { PLAN_SECTIONS } from "@/domains/sport/running";
import { listStravaActivities, stravaActivityUrl } from "@/domains/sport/strava";
import { listWorkouts, rotationState, workoutFacts } from "@/domains/sport/workouts";
import { AiAdvice, AiMonthText } from "@/components/sport/ai-advice";
import { MonthSummaryPanel } from "@/components/sport/month-summary";
import { monthSummary } from "@/domains/sport/month-summary";
import { adviceAvailability, readAdvice } from "@/domains/sport/ai-advice";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — aperçu" };

/**
 * Sport (lot 5, ADR 0028) : la séance du jour (rotation, forme du jour,
 * arrivée à la salle à confirmer), la semaine, les objectifs en cours et,
 * si Strava est branché, ses activités des 7 derniers jours (affichées
 * seulement, jamais gardées plus longtemps ni envoyées à Claude).
 */
export default async function SportPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const period = parsePeriod((await searchParams).periode);
  const monday = startOfWeek(today);
  const [state, readiness, week, goals, strava, receipts, suggestion, planned, availability, advice] = await Promise.all([
    rotationState(pool, today),
    getReadiness(pool, today),
    listWorkouts(pool, { from: monday, to: today, status: "done" }),
    listGoals(pool, today),
    stravaStatus(pool),
    listReceipts(pool, 1),
    todaySuggestion(pool, today),
    upcomingPlanned(pool, today),
    adviceAvailability(pool),
    readAdvice(pool, getKeyring()),
  ]);
  // Plan unique 39 : deux périodes de suite (la choisie et celle d'avant), pour la progression.
  const facts = await workoutFacts(pool, { from: addDays(today, -(2 * period - 1)), to: today });
  // Toutes les séances faites : douze semaines de volume, et les records, qui se calculent sur tout l'historique.
  const allFacts = await workoutFacts(pool);
  const records = recentRecords(allFacts);
  const month = monthSummary(allFacts, today);
  const summary = overview(
    facts,
    period,
    today,
    state.trainingWeekdays,
    state.pending.map((w) => localDate(w.startedAt)),
  );
  // Passages reçus pendant chaque visite à confirmer : la durée proposée vient de là.
  const visits = await visitEstimates(
    pool,
    state.pending.map((w) => w.id),
  );
  const stravaActivities = strava.connector?.enabled ? await listStravaActivities(pool) : [];
  const recent = await listWorkouts(pool, { from: addDays(today, -7), to: today, status: "done" });
  const plan = state.plan;
  const light = readiness && readinessSuggestsLight(readiness.level);
  const weekMinutes = Math.round(week.reduce((s, w) => s + (w.durationSeconds ?? 0), 0) / 60);
  const weekKm = week.reduce((s, w) => s + (w.distanceM ?? 0), 0);
  const activeGoals = goals.filter((g) => g.status === "active").slice(0, 4);
  // Une activité Strava est « dans ton journal » quand une séance d'Apple Santé a commencé à 10 minutes près : calculé à l'affichage, jamais gardé.
  const inJournal = (startedAt: Date) => recent.some((w) => Math.abs(w.startedAt.getTime() - startedAt.getTime()) <= 10 * 60_000);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Sport</h1>
          <p className="page-intro">
            Le journal de toutes tes séances, venues d&apos;Apple Santé, de ton arrivée à la salle ou saisies ici. La rotation avance toute
            seule ; la forme du jour propose une version allégée après une mauvaise nuit.
          </p>
        </div>
        <Link className="lnk" href="/reglages/sport">
          Réglages →
        </Link>
      </div>

      {receipts.length === 0 && (
        <p className="alert">
          Apple Santé n&apos;a encore rien envoyé. Installe Health Auto Export sur l&apos;iPhone et crée l&apos;automatisation vers SYLAS :{" "}
          <Link href="/reglages/sport">Réglages › Sport</Link> (pas à pas : docs/runbooks/brancher-apple-sante.md).
        </p>
      )}

      <SportOverviewTabs current="apercu" />

      {/* Style Givre (lot 5) : la semaine en cours d'abord, comme sur Aujourd'hui (mêmes pastilles, même calcul). */}
      <SportWeekSummary week={sportWeek(facts, today, state.trainingWeekdays)} />

      <GoalHallProposals
        proposals={goals.flatMap((g) => {
          const p = hallProposal(g);
          return p ? [{ goalId: g.id, ...p }] : [];
        })}
      />

      <div className="g">
        <AiAdvice section="overview" availability={availability} stored={advice} />
        <Panel id="apercu" title="Aperçu" span={12} aside={<span className="tiny">{period} derniers jours</span>}>
          <OverviewPanel overview={summary} base="/sport" />
        </Panel>
        {/* Refonte du 30/12/2026 (idée retenue par Alex) : le bilan du mois, dans l'Aperçu. */}
        <Panel
          id="bilan-mois"
          title={`Bilan de ${month.label}`}
          span={12}
          aside={month.complete ? <span className="tiny">mois terminé</span> : undefined}
        >
          <MonthSummaryPanel month={month}>
            <AiMonthText stored={advice} />
          </MonthSummaryPanel>
        </Panel>

        {/* Maquette validée le 24/12 : le volume des douze dernières semaines et les derniers records, sur la page d'accueil du sport. */}
        <Panel id="volume" title="Volume des 12 dernières semaines" span={8} aside={<Link href="/sport/progres">Progrès</Link>}>
          <RunGymChart weeks={weeklyRunGym(allFacts, today, 12)} />
        </Panel>
        <Panel id="records" title="Records récents" span={4} aside={<Link href="/sport/progres#records">Tous</Link>}>
          {records.length === 0 ? (
            <Empty>Les records arrivent avec les séances.</Empty>
          ) : (
            <ul className="list record-list">
              {records.map((r) => (
                <li key={`${r.kind}-${r.sport ?? "tous"}`}>
                  <Link href={`/sport/seances/${r.itemId}`}>{r.label}</Link>
                  <span className="mono tiny">
                    {r.value} · {formatDay(r.day)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          id="prevues"
          title="Séances prévues"
          span={12}
          aside={
            <span className="cluster">
              <Link href="/sport/plan#proposition">Semaine proposée</Link>
              <Link href="/sport/planifier">Planifier</Link>
            </span>
          }
        >
          {planned.length === 0 ? (
            <Empty>
              Rien de prévu ces deux semaines. <Link href="/sport/planifier">Planifier une séance</Link> la met dans l&apos;agenda.
            </Empty>
          ) : (
            <ul className="list" aria-label="Séances prévues" style={{ gap: 6 }}>
              {planned.map((p) => (
                <li key={p.workoutId} className="row routine-head">
                  <Link href={`/sport/seances/${p.workoutId}`}>
                    {p.name}
                    <span className="tiny muted" style={{ marginLeft: 6 }}>
                      ({PLAN_SECTIONS[p.section]})
                    </span>
                  </Link>
                  <span className="tiny muted">
                    {formatDay(localDate(p.start))} à {formatTime(p.start)}
                    {p.state === "missed" && " · pas encore faite"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="aujourdhui" title="Aujourd'hui" span={6} aside={<b>{formatDay(today)}</b>}>
          <div className="stack">
            {plan.kind === "none" && (
              <Empty>
                Pas encore de rotation. Crée tes séances (A, B, C, D…) dans <Link href="/sport/plan">Salle › Rotation</Link> : SYLAS
                annoncera la suivante.
              </Empty>
            )}
            {plan.kind === "rest" && (
              <p>
                Repos aujourd&apos;hui. Prochaine séance : <strong>{plan.routine.name}</strong>, {formatDay(plan.nextDay)}.
              </p>
            )}
            {plan.kind === "done" && (
              <p>
                Séance du jour faite
                {plan.routine ? (
                  <>
                    {" "}
                    : <strong>{plan.routine.name}</strong>
                  </>
                ) : (
                  ""
                )}
                . ✓
              </p>
            )}
            {(plan.kind === "planned" || plan.kind === "next") && (
              // Une ligne et une flèche (30/12/2026) : le détail ne prend de la place que si Alex le demande.
              <details className="session-fold">
                <summary>
                  <span>
                    {plan.kind === "planned" ? "Séance prévue" : "Prochaine séance"} : <strong>{plan.routine.name}</strong>
                    {plan.routine.exercises.length > 0 && (
                      <span className="tiny muted">
                        {" "}
                        · {plan.routine.exercises.length} exercice{plan.routine.exercises.length > 1 ? "s" : ""}
                      </span>
                    )}
                    {light && <span className="tiny warn"> · version allégée proposée</span>}
                    <span className="sr"> : afficher ou masquer le détail</span>
                  </span>
                </summary>
                <div className="stack" style={{ gap: 10 }}>
                  {suggestion && (
                    <div className="stack" style={{ gap: 6 }}>
                      <p className="tiny soft" style={{ margin: 0 }}>
                        {suggestion.why}
                      </p>
                      {suggestion.overlap && (
                        <p className="tiny" role="note" style={{ margin: 0 }}>
                          {suggestion.overlap}
                        </p>
                      )}
                      {suggestion.primary.length > 0 && (
                        <MuscleMap id="muscles-suggestion" primary={suggestion.primary} secondary={suggestion.secondary} />
                      )}
                    </div>
                  )}
                  {plan.routine.exercises.length > 0 && (
                    <ul className="list" style={{ gap: 4 }}>
                      {plan.routine.exercises.map((e, i) => (
                        <li key={`${e.exerciseId}-${i}`} className="row" style={{ alignItems: "baseline", flexWrap: "wrap" }}>
                          <span>
                            {supersetPartner(plan.routine.exercises, i) && (
                              <span className="tiny" title="En superset avec l'exercice précédent">
                                <span aria-hidden="true">↔ </span>
                                <span className="sr">En superset avec l&apos;exercice précédent : </span>
                              </span>
                            )}
                            {exerciseLabel(e)}
                          </span>
                          <span className="tiny muted">{formatPrescription(e)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {plan.routine.content && <p className="prose tiny soft">{plan.routine.content}</p>}
                  {light && (
                    <div className="alert" data-tone="warning">
                      <p>
                        <strong>Version allégée proposée.</strong> {plan.routine.lightContent ?? DEFAULT_LIGHT_SESSION}
                      </p>
                    </div>
                  )}
                  <div className="cluster">
                    <Link className="btn small" href="/sport/plan">
                      Modifier la séance
                    </Link>
                  </div>
                </div>
              </details>
            )}
            {!readiness && state.readinessEnabled && (
              <p className="tiny soft">Forme du jour : pas encore de mesure reçue (sommeil, récupération) aujourd&apos;hui.</p>
            )}
            {readiness && state.readinessEnabled && (
              <p className="tiny soft">
                Forme du jour : {READINESS_LABELS[readiness.level]}
                {readiness.reasons.length > 0 && ` (${readiness.reasons.map((r) => READINESS_REASON_LABELS[r]).join(", ")})`}. Détail dans{" "}
                <Link href="/sante/mesures">Santé › Mesures</Link>.
              </p>
            )}
            {state.pending.length > 1 && (
              <ConfirmAllPending items={state.pending.map((w) => ({ id: w.id, minutes: visits.get(w.id)?.estimate?.minutes ?? null }))} />
            )}
            {state.pending.map((w) => {
              const visit = visits.get(w.id);
              const day = localDate(w.startedAt);
              const when = day === today ? "aujourd'hui" : day === addDays(today, -1) ? "hier" : formatDay(day);
              return (
                <div key={w.id} className="stack pending-visit" style={{ gap: 6 }}>
                  <p>
                    <strong>
                      {w.place ?? "Salle"}, {when} à {formatTime(w.arrivedAt ?? w.startedAt)}
                      {w.routineName ? ` — séance ${w.routineName}` : ""}
                      {visit?.estimate ? `, environ ${spokenMinutes(visit.estimate.minutes)}` : ""} ?
                    </strong>
                  </p>
                  {visit?.estimate ? (
                    <p className="tiny soft">
                      Durée estimée d&apos;après {visit.estimate.checkins} passages, à {visit.estimate.marginMinutes} min près.
                    </p>
                  ) : (
                    <p className="tiny soft">
                      Un seul passage reçu : pas de durée estimée. Ta montre, si elle envoie la séance, la confirme seule.
                    </p>
                  )}
                  <PendingWorkoutActions
                    id={w.id}
                    label={`arrivée de ${formatTime(w.arrivedAt ?? w.startedAt)}`}
                    estimateMinutes={visit?.estimate?.minutes ?? null}
                  />
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel
          id="semaine"
          title="Cette semaine"
          span={6}
          aside={
            <b>
              {week.length} séance{week.length > 1 ? "s" : ""}
            </b>
          }
        >
          {week.length === 0 ? (
            <Empty>Aucune séance depuis lundi.</Empty>
          ) : (
            <div className="stack">
              <p className="mono">
                {formatDuration(weekMinutes * 60)}
                {weekKm > 0 && ` · ${formatDistance(weekKm)}`}
              </p>
              <ul className="list" style={{ gap: 6 }}>
                {week.map((w) => (
                  <li key={w.id} className="row">
                    <Link href={`/sport/seances/${w.id}`}>{w.title}</Link>
                    <span className="mono tiny muted">
                      {formatDay(localDate(w.startedAt))} · {formatDuration(w.durationSeconds)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Link className="lnk" href="/sport/seances">
            Toutes les séances →
          </Link>
        </Panel>

        <Panel id="objectifs" title="Objectifs" span={6} aside={<Link href="/sport/progres">Progrès</Link>}>
          {activeGoals.length === 0 ? (
            <Empty>
              Aucun objectif en cours. Ajoute-en un dans <Link href="/sport/progres">Progrès</Link> (500 km en 2027, un semi-marathon…).
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {activeGoals.map((g) => (
                <li key={g.id} className="stack" style={{ gap: 4 }}>
                  <div className="row">
                    <Link href={`/sport/objectifs/${g.id}`}>{g.title}</Link>
                    <span className="mono tiny muted">
                      {g.progress
                        ? `${formatGoalValue(g.metric!, g.progress.value)} / ${formatGoalValue(g.metric!, g.progress.target)} ${GOAL_METRIC_LABELS[g.metric!]}`
                        : g.daysLeft !== null && g.daysLeft >= 0
                          ? `J−${g.daysLeft}`
                          : "course passée, à confirmer"}
                    </span>
                  </div>
                  {g.progress && (
                    <div className="bar" role="img" aria-label={`${Math.round(g.progress.ratio * 100)} % atteint`}>
                      <span style={{ "--value": `${Math.round(g.progress.ratio * 100)}%` } as CSSProperties} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {strava.connector?.enabled && (
          <Panel id="strava" title="Strava · 7 derniers jours" span={6} aside={<span className="tiny">affiché seulement</span>}>
            {stravaActivities.length === 0 ? (
              <Empty>
                Aucune activité Strava ces 7 derniers jours
                {strava.connector.last_success_at ? ` (lu ${formatAgo(strava.connector.last_success_at)})` : " : première lecture en cours"}
                .
              </Empty>
            ) : (
              <ul className="list" style={{ gap: 8 }}>
                {stravaActivities.map((a) => (
                  <li key={a.id} className="row" style={{ alignItems: "baseline" }}>
                    <span>
                      {a.name}
                      <span className="tiny muted">
                        {" "}
                        · {formatDay(localDate(a.startedAt))}
                        {a.distanceM ? ` · ${formatDistance(a.distanceM)}` : ""}
                        {a.kudos ? ` · ${formatInteger(a.kudos)} kudos` : ""}
                        {inJournal(a.startedAt) ? " · dans ton journal" : ""}
                      </span>
                    </span>
                    <a className="lnk tiny" href={stravaActivityUrl(a.id)} target="_blank" rel="noreferrer">
                      Voir sur Strava<span className="sr"> : {a.name}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <p className="tiny soft" style={{ marginTop: 8 }}>
              Données de Strava, gardées 7 jours au plus et jamais envoyées à Claude (règles de l&apos;API Strava). Le journal durable vient
              d&apos;Apple Santé.
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
