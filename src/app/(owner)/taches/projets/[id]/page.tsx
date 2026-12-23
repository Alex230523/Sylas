import Link from "next/link";
import { SourceLinks } from "@/components/transform/source-links";
import { notFound } from "next/navigation";
import { formatDay } from "@/components/format";
import { ContextChip, Panel } from "@/components/hud";
import { ProjectEditor, ProjectTaskForm } from "@/components/tasks/project-forms";
import { TaskList } from "@/components/tasks/task-list";
import { toTaskItem } from "@/components/tasks/to-item";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import { getProject, listProjects, PROJECT_STATUS_LABELS } from "@/domains/tasks/projects";
import { listTasks } from "@/domains/tasks/tasks";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Projet" };

const eur = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });

/** Un projet : ses tâches rangées par rubrique, ses sous-projets, ses réglages. */
export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const today = localDate();
  const project = await getProject(pool, id);
  if (!project) notFound();
  const [tasks, contexts, all] = await Promise.all([
    listTasks(pool, { projectId: id, today }),
    listContexts(pool),
    listProjects(pool, { includeDone: true }),
  ]);
  const children = all.filter((p) => p.parentProjectId === id);
  const headings = [...new Set(tasks.map((t) => t.heading ?? ""))].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : 0));

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/taches">Tâches</Link> / <Link href="/taches/projets">Projets</Link>
          {project.parentProjectId && (
            <>
              {" "}
              / <Link href={`/taches/projets/${project.parentProjectId}`}>{project.parentTitle}</Link>
            </>
          )}
        </p>
        <h1 style={{ fontSize: 24, margin: "6px 0 8px" }}>{project.title}</h1>
        <SourceLinks itemId={project.id} />
        <div className="cluster">
          <span className="chip">{PROJECT_STATUS_LABELS[project.status]}</span>
          {project.contextLabel && <ContextChip label={project.contextLabel} color={project.contextColor} />}
          <span className="mono tiny muted">
            {project.doneTasks} faite(s) · {project.openTasks} ouverte(s)
          </span>
          {project.filingOn && <span className="mono tiny">Dépôt le {formatDay(project.filingOn)}</span>}
          {project.requestedEur !== null && <span className="mono tiny">Demandé : {eur.format(project.requestedEur)}</span>}
        </div>
      </div>
      <div className="g">
        <section className="panel s8" aria-labelledby="taches-projet">
          <h2 id="taches-projet" className="lbl">
            <span>Tâches</span>
          </h2>
          <div className="stack" style={{ gap: 20 }}>
            {tasks.length === 0 && <p className="empty">Pas encore de tâche dans ce projet.</p>}
            {headings.map((heading) => (
              <div key={heading || "sans-rubrique"} className="stack">
                {heading && <h3 className="mono tiny muted">{heading}</h3>}
                <TaskList
                  tasks={tasks.filter((t) => (t.heading ?? "") === heading).map(toTaskItem)}
                  today={today}
                  empty=""
                  showProject={false}
                />
              </div>
            ))}
            <ProjectTaskForm projectId={project.id} />
          </div>
        </section>
        <div className="s4 stack">
          {children.length > 0 && (
            <Panel id="sous-projets" title="Sous-projets" span={12}>
              <ul className="list">
                {children.map((child) => (
                  <li key={child.id} className="row">
                    <Link href={`/taches/projets/${child.id}`}>{child.title}</Link>
                    <span className="mono tiny muted">
                      {child.doneTasks}/{child.openTasks + child.doneTasks}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel id="reglages-projet" title="Réglages du projet" span={12}>
            <ProjectEditor
              project={{
                id: project.id,
                title: project.title,
                notes: project.notes,
                contextId: project.contextId,
                status: project.status,
                filingOn: project.filingOn,
                requestedEur: project.requestedEur,
              }}
              contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
            />
          </Panel>
        </div>
      </div>
    </div>
  );
}
