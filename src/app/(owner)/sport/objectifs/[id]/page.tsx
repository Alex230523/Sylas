import type { CSSProperties } from "react";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDay, formatDayLong } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { GoalActions } from "@/components/sport/progress-editors";
import {
  ConfirmResultForm,
  GoalEditForm,
  HallOfFameOption,
  RemoveGoalButton,
  StepsEditor,
  StepToggle,
} from "@/components/sport/goal-detail";
import { localDate } from "@/lib/time";
import { formatDistance, formatKm, sportLabel } from "@/domains/sport/format";
import { GoalHallProposals } from "@/components/sport/goal-hall-proposal";
import { getGoal, hallProposal } from "@/domains/sport/goals";
import { formatGoalValue, formatRaceTime, GOAL_METRIC_LABELS, targetPace, type GoalState } from "@/domains/sport/progress";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objectif" };

const STATE_LABELS: Record<GoalState, string> = {
  upcoming: "à venir",
  today: "c'est aujourd'hui",
  past: "date passée, résultat à confirmer",
  achieved: "réalisé",
  confirmed: "résultat confirmé",
  abandoned: "abandonné",
};

const STEP_LABELS = { reached: "atteinte", late: "en retard", pending: "à venir" } as const;

/**
 * Fiche d'un objectif sportif (plan unique 43) : l'épreuve, le compte à
 * rebours, les étapes et la progression, le résultat à confirmer et l'option
 * Hall of Fame. Lien direct depuis Progrès, Course et le Hall of Fame.
 */
export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const today = localDate();
  const goal = await getGoal(getPool(), id, today);
  if (!goal) notFound();
  const race = goal.kind === "race";
  const confirmed = goal.resultConfirmedAt !== null;
  const reached = goal.steps.filter((s) => s.state === "reached").length;
  const longestRatio =
    race && goal.longest?.distanceM && goal.raceDistanceM ? Math.min(1, goal.longest.distanceM / goal.raceDistanceM) : null;
  const canConfirm = race && goal.status !== "abandoned" && goal.raceOn !== null && goal.raceOn <= today;
  const facts: [string, string][] = race
    ? [
        ...(goal.eventName ? ([["Épreuve", goal.eventName]] as [string, string][]) : []),
        ["Jour", formatDayLong(goal.raceOn!)],
        ["Distance", formatDistance(goal.raceDistanceM)],
        ...(goal.raceTargetSeconds
          ? ([["Temps visé", `${formatRaceTime(goal.raceTargetSeconds)} · ${targetPace(goal.raceDistanceM!, goal.raceTargetSeconds)}`]] as [
              string,
              string,
            ][])
          : []),
        ["Sport", goal.sport ? sportLabel(goal.sport) : "course à pied"],
      ]
    : [
        ["Mesure", `${formatGoalValue(goal.metric!, goal.target!)} ${GOAL_METRIC_LABELS[goal.metric!]}`],
        ["Période", `du ${formatDay(goal.startsOn!)} au ${formatDay(goal.endsOn!)}`],
        ["Sport", goal.sport ? sportLabel(goal.sport) : "tous les sports"],
      ];

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/sport">Sport</Link> / <Link href="/sport/progres#objectifs">Progrès</Link>
          {race && (goal.sport ?? "running") === "running" && (
            <>
              {" "}
              / <Link href="/sport/course">Course</Link>
            </>
          )}
        </p>
        <h1 className="page-title">{goal.title}</h1>
        <p className="tiny soft">
          {goal.eventName && `${goal.eventName} · `}
          {STATE_LABELS[goal.state]}
          {goal.countdown && goal.status === "active" && goal.state !== "today" && ` · ${goal.countdown.label}`}
        </p>
      </div>

      {(() => {
        const p = hallProposal(goal);
        return p ? <GoalHallProposals proposals={[{ goalId: goal.id, ...p }]} /> : null;
      })()}

      <div className="g">
        <Panel
          id="objectif"
          title={race ? "La course" : "L'objectif"}
          span={6}
          aside={goal.countdown ? <b>{goal.countdown.label}</b> : undefined}
        >
          <dl className="facts">
            {facts.map(([label, value]) => (
              <div key={label} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel
          id="progression"
          title="Progression"
          span={6}
          aside={race && goal.steps.length ? <b>{`${reached}/${goal.steps.length}`}</b> : undefined}
        >
          <div className="stack">
            {goal.progress && goal.metric && (
              <>
                <div className="bar" role="img" aria-label={`${Math.round(goal.progress.ratio * 100)} % atteint`}>
                  <span style={{ "--value": `${Math.round(goal.progress.ratio * 100)}%` } as CSSProperties} />
                </div>
                <p className="tiny soft">
                  {formatGoalValue(goal.metric, goal.progress.value)} / {formatGoalValue(goal.metric, goal.progress.target)}{" "}
                  {GOAL_METRIC_LABELS[goal.metric]}
                </p>
              </>
            )}
            {race && (
              <>
                {longestRatio !== null && goal.longest ? (
                  <>
                    <div className="bar" role="img" aria-label={`Plus longue sortie : ${Math.round(longestRatio * 100)} % de la distance`}>
                      <span style={{ "--value": `${Math.round(longestRatio * 100)}%` } as CSSProperties} />
                    </div>
                    <p className="tiny soft">
                      Plus longue sortie depuis le {formatDay(goal.createdOn)} :{" "}
                      <Link href={`/sport/seances/${goal.longest.itemId}`}>{formatDistance(goal.longest.distanceM)}</Link> le{" "}
                      {formatDay(goal.longest.day)}, sur {formatDistance(goal.raceDistanceM)}.
                    </p>
                  </>
                ) : (
                  <p className="tiny soft">Pas encore de sortie (préparation commencée le {formatDay(goal.createdOn)})</p>
                )}
                {goal.steps.length === 0 ? (
                  <Empty>Aucune étape : ajoute des repères (« courir 15 km avant mars »).</Empty>
                ) : (
                  <ol className="list" style={{ gap: 8 }}>
                    {goal.steps.map((s) => (
                      <li key={s.id} className="row" style={{ flexWrap: "wrap", alignItems: "center" }}>
                        <span>
                          <span className={s.state === "reached" ? "acc" : s.state === "late" ? "warn" : "muted"} aria-hidden="true">
                            {s.state === "reached" ? "✓ " : s.state === "late" ? "! " : "○ "}
                          </span>
                          {s.label}
                          <span className="tiny muted">
                            {" "}
                            · {STEP_LABELS[s.state]}
                            {s.distanceM ? ` · ${formatKm(s.distanceM / 1000)}` : ""}
                            {s.dueOn ? ` · pour le ${formatDay(s.dueOn)}` : ""}
                            {s.reachedOn ? ` · le ${formatDay(s.reachedOn)}` : ""}
                          </span>
                          {s.itemId && (
                            <Link href={`/sport/seances/${s.itemId}`} className="tiny" style={{ marginLeft: 6 }}>
                              voir la séance
                            </Link>
                          )}
                        </span>
                        {goal.status !== "abandoned" && <StepToggle goalId={goal.id} step={s} reached={s.state === "reached"} />}
                      </li>
                    ))}
                  </ol>
                )}
                {goal.status !== "abandoned" && !confirmed && (
                  <details>
                    <summary className="tiny">Ajouter ou retirer une étape</summary>
                    <div style={{ marginTop: 8 }}>
                      <StepsEditor goalId={goal.id} steps={goal.steps} />
                    </div>
                  </details>
                )}
              </>
            )}
          </div>
        </Panel>

        <Panel id="resultat" title="Résultat" span={6}>
          <div className="stack">
            {race ? (
              <>
                {goal.result ? (
                  <p>
                    Séance trouvée :{" "}
                    <Link href={`/sport/seances/${goal.result.itemId}`}>
                      {formatDistance(goal.result.distanceM)} le {formatDay(goal.result.day)}
                    </Link>
                    {goal.result.durationSeconds ? ` en ${formatRaceTime(goal.result.durationSeconds)}` : ""}.
                  </p>
                ) : (
                  <p className="tiny soft">
                    {goal.raceOn && goal.raceOn > today
                      ? "La course n'a pas encore eu lieu."
                      : "Aucune séance de cette distance ce jour-là : confirme ton temps si tu as couru sans montre."}
                  </p>
                )}
                {confirmed && goal.resultSeconds && (
                  <p>
                    <b>Temps officiel : {formatRaceTime(goal.resultSeconds)}</b>
                    {goal.raceDistanceM ? (
                      <span className="tiny muted"> · {targetPace(goal.raceDistanceM, goal.resultSeconds)}</span>
                    ) : null}
                    {goal.raceTargetSeconds ? (
                      <span className="tiny muted">
                        {" "}
                        · {goal.resultSeconds <= goal.raceTargetSeconds ? "temps visé tenu" : "au-dessus du temps visé"}
                      </span>
                    ) : null}
                  </p>
                )}
                {canConfirm && !(confirmed && goal.trophyId) && (
                  <ConfirmResultForm
                    goalId={goal.id}
                    suggested={goal.resultSeconds ?? goal.result?.durationSeconds ?? null}
                    confirmed={confirmed}
                  />
                )}
              </>
            ) : (
              <p className="tiny soft">
                {goal.status === "achieved"
                  ? "Objectif atteint : il se confirme seul, par tes séances."
                  : "Il se confirmera seul, par tes séances."}
              </p>
            )}
            <HallOfFameOption key={String(goal.hallOfFame)} goalId={goal.id} on={goal.hallOfFame} kind={goal.kind} />
            {goal.trophyId ? (
              <p className="tiny">
                Inscrit au Hall of Fame : <Link href={`/hall-of-fame#trophee-${goal.trophyId}`}>voir le trophée</Link>
              </p>
            ) : (
              goal.hallOfFame && (
                <p className="tiny soft">
                  {race ? "Le trophée arrivera quand tu auras confirmé le résultat." : "Le trophée arrivera quand l'objectif sera atteint."}
                </p>
              )
            )}
          </div>
        </Panel>

        <Panel id="modifier" title="Modifier" span={6}>
          <div className="stack">
            <GoalEditForm
              goal={{
                id: goal.id,
                kind: goal.kind,
                title: goal.title,
                eventName: goal.eventName,
                raceOn: goal.raceOn,
                distanceKm: goal.raceDistanceM ? goal.raceDistanceM / 1000 : null,
                targetMinutes: goal.raceTargetSeconds ? Math.round(goal.raceTargetSeconds / 60) : null,
                confirmed,
              }}
            />
            <div className="cluster">
              {goal.status !== "achieved" && <GoalActions id={goal.id} title={goal.title} status={goal.status} hideRemove />}
              <RemoveGoalButton goalId={goal.id} title={goal.title} />
            </div>
          </div>
        </Panel>
      </div>
      <p>
        <Link href="/sport/progres#objectifs">← Retour aux objectifs</Link>
      </p>
    </div>
  );
}
