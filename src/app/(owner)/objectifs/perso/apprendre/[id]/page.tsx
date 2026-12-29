import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { LinkManager } from "@/components/items/link-manager";
import {
  LearningForm,
  LearningRemove,
  LearningStageButton,
  StepAdd,
  StepRow,
  TaskAdd,
  TimeAdd,
  TimeRemove,
} from "@/components/objectives/learning-forms";
import { PACE_LABELS, paceOf } from "@/domains/objectives/format";
import { getLearning } from "@/domains/objectives/learning";
import {
  formatMinutes,
  LEARNING_KIND_IDS,
  LEARNING_KINDS,
  LEARNING_STAGE_IDS,
  LEARNING_STAGES,
} from "@/domains/objectives/learning-format";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Apprentissage" };
export const dynamic = "force-dynamic";

/**
 * Un apprentissage (ADR 0075) : ce qu'Alex vise, où il en est, son plan, le
 * temps passé (saisi à la main et séances de concentration des tâches
 * reliées), et ses liens.
 */
export default async function LearningPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const today = localDate();
  const goal = await getLearning(pool, id);
  if (!goal) notFound();
  const links = await listLinks(pool, id);
  const pace = goal.stage === "active" && goal.percent !== null ? paceOf(goal.percent, goal.startedOn, goal.targetOn, today) : null;

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/objectifs/perso#apprendre">Objectifs perso · Apprendre</Link>
        </p>
        <h1 className="page-title">{goal.title}</h1>
        <p className="page-intro">
          {LEARNING_KINDS[goal.kind]} · {LEARNING_STAGES[goal.stage]}
          {goal.startedOn ? ` · commencé le ${formatDay(goal.startedOn)}` : ""}
          {goal.targetOn ? ` · pour le ${formatDay(goal.targetOn)}` : ""}
          {goal.finishedOn ? ` · acquis le ${formatDay(goal.finishedOn)}` : ""}
        </p>
        <div className="cluster">
          {(goal.stage === "wish" || goal.stage === "paused" || goal.stage === "dropped") && (
            <LearningStageButton
              id={goal.id}
              stage="active"
              label={goal.stage === "wish" ? "Je commence" : "Je reprends"}
              title={goal.title}
            />
          )}
          {goal.stage === "active" && (
            <>
              <LearningStageButton id={goal.id} stage="done" label="Acquis" title={goal.title} />
              <LearningStageButton id={goal.id} stage="paused" label="Mettre en pause" title={goal.title} />
            </>
          )}
          <LearningRemove id={goal.id} title={goal.title} />
        </div>
      </div>
      <div className="g">
        <Panel
          id="avancement"
          title="Avancement"
          aside={pace ? <span className="mono tiny">{PACE_LABELS[pace]}</span> : undefined}
          span={6}
        >
          {goal.aim && <p style={{ marginTop: 0 }}>{goal.aim}</p>}
          {goal.percent !== null && (
            <div className="bar" role="img" aria-label={`${goal.title} : ${goal.percent} %`}>
              <span style={{ "--value": `${goal.percent}%` } as CSSProperties} />
            </div>
          )}
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Temps passé</span>
              <span className="mono">
                {formatMinutes(goal.minutes)}
                {goal.targetHours ? ` sur ${formatMinutes(goal.targetHours * 60)}` : ""}
              </span>
            </li>
            <li className="row">
              <span>dont saisi à la main</span>
              <span className="mono">{formatMinutes(goal.manualMinutes)}</span>
            </li>
            <li className="row">
              <span>dont séances de concentration</span>
              <span className="mono">{formatMinutes(goal.focusMinutes)}</span>
            </li>
            <li className="row">
              <span>Plan</span>
              <span className="mono">
                {goal.stepsDone} sur {goal.stepsTotal}
              </span>
            </li>
          </ul>
          {goal.percent === null && <p className="tiny soft">Donne une durée visée ou un plan pour mesurer l&apos;avancement.</p>}
        </Panel>
        <Panel id="fiche" title="Fiche" span={6}>
          <LearningForm
            learning={{
              id: goal.id,
              title: goal.title,
              aim: goal.aim,
              kind: goal.kind,
              stage: goal.stage,
              targetHours: goal.targetHours,
              startedOn: goal.startedOn,
              targetOn: goal.targetOn,
            }}
            kinds={LEARNING_KIND_IDS.map((k) => ({ id: k, label: LEARNING_KINDS[k] }))}
            stages={LEARNING_STAGE_IDS.map((s) => ({ id: s, label: LEARNING_STAGES[s] }))}
          />
        </Panel>
        <Panel id="plan" title="Plan" aside={<b>{`${goal.stepsDone} / ${goal.stepsTotal}`}</b>} span={6}>
          {goal.steps.length === 0 ? (
            <Empty>Pas encore d&apos;étape. Découpe l&apos;apprentissage en étapes à cocher.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {goal.steps.map((step) => (
                <StepRow
                  key={step.id}
                  id={step.id}
                  label={step.label}
                  done={step.doneOn !== null}
                  detail={step.doneOn ? `fait le ${formatDay(step.doneOn)}` : step.dueOn ? `pour le ${formatDay(step.dueOn)}` : ""}
                />
              ))}
            </ul>
          )}
          <StepAdd goalId={goal.id} />
        </Panel>
        <Panel id="temps" title="Temps noté" aside={<b>{formatMinutes(goal.manualMinutes)}</b>} span={6}>
          <TimeAdd goalId={goal.id} />
          {goal.time.length === 0 ? (
            <Empty>Aucun temps noté à la main.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {goal.time.map((t) => (
                <li key={t.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    {formatDay(t.spentOn)} · <span className="mono">{formatMinutes(t.minutes)}</span>
                    {t.note && <span className="tiny soft"> · {t.note}</span>}
                  </span>
                  <span className="cluster">
                    <TimeRemove id={t.id} label={`${formatMinutes(t.minutes)} le ${formatDay(t.spentOn)}`} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="taches" title="Tâches reliées" aside={<b>{goal.tasks.length}</b>} span={6}>
          <p className="tiny soft" style={{ marginTop: 0 }}>
            Une séance de concentration lancée sur une de ces tâches compte dans le temps passé, une fois terminée.
          </p>
          {goal.tasks.length === 0 ? (
            <Empty>Aucune tâche reliée.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {goal.tasks.map((task) => (
                <li key={task.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    <Link href={`/taches/${task.id}`}>{task.title}</Link>
                    {task.closed && <span className="tiny soft"> · terminée</span>}
                  </span>
                  <span className="mono tiny">{formatMinutes(task.focusMinutes)}</span>
                </li>
              ))}
            </ul>
          )}
          <TaskAdd goalId={goal.id} />
        </Panel>
        <Panel id="liens" title="Liens" aside={<b>{links.length}</b>} span={6}>
          <LinkManager
            itemId={goal.id}
            links={links.map((l) => ({
              linkId: l.linkId,
              label: l.label,
              item: { id: l.item.id, title: l.item.title, kind: l.item.kind, archived: l.item.archived },
            }))}
            relations={RELATION_IDS.map((r) => ({ id: r, label: RELATIONS[r].label }))}
          />
        </Panel>
      </div>
    </div>
  );
}
