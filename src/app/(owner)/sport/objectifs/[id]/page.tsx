import type { CSSProperties } from "react";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDay, formatDayLong } from "@/components/format";
import { Empty, Panel, LinkButton } from "@/components/hud";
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
import {
  formatGoalValue,
  formatRaceTarget,
  formatRaceTime,
  GOAL_METRIC_LABELS,
  targetPace,
  type GoalState,
} from "@/domains/sport/progress";
import { canPlaceRace, linkedGoalMails, mailSearchTerm, raceEventOf, suggestedGoalMails } from "@/domains/sport/goal-links";
import { getSportSettings } from "@/domains/sport/plan";
import { GoalMailButton, RaceAgendaButton } from "@/components/sport/race-goal";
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
export default async function GoalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mails?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const today = localDate();
  const pool = getPool();
  const goal = await getGoal(pool, id, today);
  if (!goal) notFound();
  const race = goal.kind === "race";
  // « Relier un autre mail » : d'autres mots que le nom de la course, donnés dans l'adresse (?mails=dossard).
  const asked = ((await searchParams).mails ?? "").trim().slice(0, 80);
  const term = asked.length >= 3 ? asked : mailSearchTerm(goal);
  const [settings, raceEvent, canPlace, mails, suggested] = await Promise.all([
    getSportSettings(pool),
    race ? raceEventOf(pool, goal.id) : null,
    race ? canPlaceRace(pool) : false,
    linkedGoalMails(pool, goal.id),
    goal.status === "active" ? suggestedGoalMails(pool, goal.id, term) : [],
  ]);
  const target =
    race && goal.raceDistanceM && goal.raceTargetSeconds
      ? formatRaceTarget(goal.raceDistanceM, goal.raceTargetSeconds, settings.timeDisplay)
      : null;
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
        ...(target
          ? ([[settings.timeDisplay === "pace" ? "Allure visée" : "Temps visé", `${target.main} · ${target.other}`]] as [string, string][])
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

        {race && (
          <Panel id="agenda" title="Dans l'agenda" span={6}>
            <div className="stack">
              {raceEvent ? (
                <>
                  <p>
                    <Link href={`/agenda?vue=jour&jour=${raceEvent.date}`}>
                      <b>{raceEvent.title}</b>
                    </Link>
                    <span className="tiny muted"> · {formatDayLong(raceEvent.date)} · journée entière</span>
                  </p>
                  {raceEvent.date !== goal.raceOn && !confirmed ? (
                    <>
                      <p className="tiny warn">
                        Le rendez-vous a été déplacé au {formatDayLong(raceEvent.date)} ; l&apos;objectif dit encore le{" "}
                        {formatDayLong(goal.raceOn!)}.
                      </p>
                      <div className="cluster">
                        <RaceAgendaButton goalId={goal.id} mode="follow" label="Prendre le jour de l'agenda" />
                      </div>
                    </>
                  ) : (
                    <p className="tiny soft">
                      Changer la date ici ou dans l&apos;agenda change l&apos;autre. Retirer l&apos;objectif retire le rendez-vous.
                    </p>
                  )}
                  <div className="cluster">
                    <RaceAgendaButton goalId={goal.id} mode="hide" label="Retirer de l'agenda" />
                  </div>
                </>
              ) : canPlace ? (
                <>
                  <p className="tiny soft">Cette course n&apos;est pas dans l&apos;agenda.</p>
                  <div className="cluster">
                    <RaceAgendaButton goalId={goal.id} mode="show" label="L'inscrire à l'agenda" />
                  </div>
                </>
              ) : (
                <Empty>
                  Aucun calendrier modifiable : connecte Apple Calendar dans <Link href="/reglages/agenda">Réglages › Agenda</Link>.
                </Empty>
              )}
            </div>
          </Panel>
        )}

        <Panel id="mails" title="Mails liés" span={race ? 6 : 12} aside={mails.length ? <b>{mails.length}</b> : undefined}>
          <div className="stack">
            {mails.length === 0 ? (
              <p className="tiny soft">Aucun mail relié pour l&apos;instant (inscription, dossard, reçu…).</p>
            ) : (
              <ul className="list">
                {mails.map((m) => (
                  <li key={m.id} className="row" style={{ flexWrap: "wrap", alignItems: "center" }}>
                    <span>
                      <Link href={`/mails/${m.id}`}>{m.subject || "(sans objet)"}</Link>
                      <span className="tiny muted">
                        {" "}
                        · {m.from} · {formatDay(localDate(m.receivedAt))}
                      </span>
                    </span>
                    <GoalMailButton goalId={goal.id} linkId={m.linkId} subject={m.subject} />
                  </li>
                ))}
              </ul>
            )}
            {suggested.length > 0 && (
              <>
                <p className="tiny soft">Mails qui citent « {term} » :</p>
                <ul className="list" aria-label="Mails proposés">
                  {suggested.map((m) => (
                    <li key={m.id} className="row" style={{ flexWrap: "wrap", alignItems: "center" }}>
                      <span>
                        <Link href={`/mails/${m.id}`}>{m.subject || "(sans objet)"}</Link>
                        <span className="tiny muted">
                          {" "}
                          · {m.from} · {formatDay(localDate(m.receivedAt))}
                        </span>
                      </span>
                      <GoalMailButton goalId={goal.id} mailId={m.id} subject={m.subject} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            <details open={asked.length >= 3}>
              <summary className="tiny">Relier un autre mail</summary>
              <form method="get" action={`/sport/objectifs/${goal.id}`} className="cluster" style={{ marginTop: 8 }}>
                <label className="field" style={{ flex: 1 }}>
                  <span>Mots de l&apos;objet du mail</span>
                  <input className="input" name="mails" minLength={3} maxLength={80} defaultValue={asked} placeholder="dossard" required />
                </label>
                <button className="btn">Chercher</button>
              </form>
              {asked.length >= 3 && suggested.length === 0 && <p className="tiny soft">Aucun mail avec « {asked} » dans son objet.</p>}
            </details>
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
        <LinkButton href="/sport/progres#objectifs" icon="back">
          Retour aux objectifs
        </LinkButton>
      </p>
    </div>
  );
}
