import type { CSSProperties } from "react";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { paceText } from "@/components/objectives/cards";
import { CareerAdd, CareerRemove, CareerStatusButton, CareerValue } from "@/components/objectives/career-forms";
import { careerCard, careerFrames, listCareerGoals } from "@/domains/objectives/career";
import { formatNumber } from "@/domains/objectives/format";
import { listProjects } from "@/domains/tasks/projects";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objectifs de carrière" };
export const dynamic = "force-dynamic";

/**
 * Objectifs de carrière (ADR 0076) : un cadre par projet de SYLAS et un cadre
 * « Mon emploi », deux par deux. Un cadre de projet rappelle les tâches du
 * projet ; un nouveau cadre apparaît avec le premier objectif d'un projet.
 */
export default async function CareerObjectivesPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [goals, projects] = await Promise.all([listCareerGoals(pool), listProjects(pool)]);
  const frames = careerFrames(goals);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const framed = new Set(frames.map((f) => f.projectId));
  const others = projects
    .filter((p) => !framed.has(p.id))
    .map((p) => ({ id: p.id, label: p.parentTitle ? `${p.parentTitle} › ${p.title}` : p.title }));

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Objectifs de carrière</h1>
          <p className="page-intro">Un cadre par projet, et un pour ton emploi : ce que tu vises, pour quand, où tu en es.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "nouveau-cadre",
              label: "Un autre projet",
              title: "Un autre projet",
              wide: true,
              content: (
                <>
                  {others.length === 0 ? (
                    <Empty>
                      Tous tes projets en cours ont déjà leur cadre. Un nouveau projet se crée dans{" "}
                      <Link href="/taches/projets">Projets</Link>.
                    </Empty>
                  ) : (
                    <>
                      <p className="tiny soft" style={{ marginTop: 0 }}>
                        Le premier objectif d&apos;un projet ouvre son cadre.
                      </p>
                      <CareerAdd frame="projet" projects={others} />
                    </>
                  )}
                </>
              ),
            },
          ]}
        />
      </div>
      <div className="g">
        {frames.map((frame) => {
          const project = frame.projectId ? byId.get(frame.projectId) : undefined;
          return (
            <Panel
              key={frame.key}
              id={`cadre-${frame.key}`}
              title={frame.title}
              aside={frame.projectId ? <Link href={`/taches/projets/${frame.projectId}`}>Projet</Link> : <b>{frame.goals.length}</b>}
              span={6}
            >
              {project && (
                <p className="tiny soft" style={{ marginTop: 0 }}>
                  {project.openTasks} tâche{project.openTasks > 1 ? "s" : ""} ouverte{project.openTasks > 1 ? "s" : ""} ·{" "}
                  {project.doneTasks} faite
                  {project.doneTasks > 1 ? "s" : ""}
                </p>
              )}
              {frame.goals.length === 0 ? (
                <Empty>Aucun objectif dans ce cadre.</Empty>
              ) : (
                <ul className="list" style={{ gap: 18 }}>
                  {frame.goals.map((goal) => {
                    const card = careerCard(goal, today);
                    return (
                      <li key={goal.id} id={`objectif-${goal.id}`} className="stack" style={{ gap: 6 }}>
                        <div className="row" style={{ flexWrap: "wrap" }}>
                          <strong>{goal.title}</strong>
                          <span className="mono tiny" data-tone={card.pace === "behind" || card.pace === "late" ? "warning" : undefined}>
                            {paceText(card)}
                          </span>
                        </div>
                        {goal.percent !== null && (
                          <div className="bar" role="img" aria-label={`${goal.title} : ${goal.percent} %`}>
                            <span style={{ "--value": `${goal.percent}%` } as CSSProperties} />
                          </div>
                        )}
                        <p className="tiny soft" style={{ margin: 0 }}>
                          {goal.target
                            ? `${formatNumber(goal.value)} sur ${formatNumber(goal.target)}${goal.unit ? ` ${goal.unit}` : ""} · ${goal.percent} %`
                            : "Sans mesure"}
                          {goal.targetOn ? ` · pour le ${formatDay(goal.targetOn)}` : ""}
                          {goal.achievedOn ? ` · atteint le ${formatDay(goal.achievedOn)}` : ""}
                        </p>
                        {goal.status === "active" && goal.target !== null && (
                          <CareerValue id={goal.id} value={goal.value} title={goal.title} unit={goal.unit} />
                        )}
                        <div className="cluster">
                          {goal.status === "active" ? (
                            <>
                              <CareerStatusButton id={goal.id} status="achieved" label="Atteint" title={goal.title} />
                              <CareerStatusButton id={goal.id} status="abandoned" label="Abandonner" title={goal.title} />
                            </>
                          ) : (
                            <CareerStatusButton id={goal.id} status="active" label="Rouvrir" title={goal.title} />
                          )}
                          <CareerRemove id={goal.id} title={goal.title} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {frame.key !== "none" && (
                <div style={{ marginTop: 12 }}>
                  <DialogButton label="Ajouter un objectif" hidden={` : ${frame.title}`} title={`Nouvel objectif : ${frame.title}`} wide>
                    <CareerAdd frame={frame.title} projectId={frame.projectId} />
                  </DialogButton>
                </div>
              )}
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
