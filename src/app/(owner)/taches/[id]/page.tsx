import Link from "@/components/link";
import { SourceLinks } from "@/components/transform/source-links";
import { notFound } from "next/navigation";
import { formatDateTime } from "@/components/format";
import { ContextChip, Panel } from "@/components/hud";
import { LinkManager } from "@/components/items/link-manager";
import { TaskList } from "@/components/tasks/task-list";
import { TaskToEventButton, TaskToEventWindow } from "@/components/calendar/nature-switch";
import { PlanForm, SubtaskForm, TaskEditor } from "@/components/tasks/task-editor";
import { toTaskItem } from "@/components/tasks/to-item";
import { UnplanButton } from "@/components/tasks/unplan-button";
import { listContexts } from "@/lib/contexts/contexts";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { localDate } from "@/lib/time";
import { listCalendars } from "@/domains/calendar/calendars";
import { listCategories } from "@/domains/tasks/categories";
import { listProjects } from "@/domains/tasks/projects";
import { getTask, listTasks, STATUS_LABELS } from "@/domains/tasks/tasks";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Tâche" };

/** Fiche d'une tâche : édition, sous-tâches, créneau dans l'agenda, liens (événement préparé…). */
export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const today = localDate();
  const task = await getTask(pool, id, today);
  if (!task) notFound();
  const [subtasks, contexts, categories, projects, calendars, links] = await Promise.all([
    listTasks(pool, { parentTaskId: id, today }),
    listContexts(pool),
    listCategories(pool),
    listProjects(pool),
    listCalendars(pool),
    listLinks(pool, id),
  ]);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/taches">Tâches</Link>
          {task.projectId && (
            <>
              {" "}
              / <Link href={`/taches/projets/${task.projectId}`}>{task.projectTitle}</Link>
            </>
          )}
          {task.parentTaskId && (
            <>
              {" "}
              / <Link href={`/taches/${task.parentTaskId}`}>{task.parentTitle}</Link>
            </>
          )}
        </p>
        <h1 className="page-title detail-title">{task.title}</h1>
        <div className="cluster">
          <span className="chip">{STATUS_LABELS[task.status]}</span>
          {task.contextLabel && <ContextChip label={task.contextLabel} color={task.contextColor} />}
          <span className="level" data-level={task.urgencyLevel}>
            Urgence {task.urgencyLevel} · {task.urgency}
          </span>
          {task.source !== "sylas" && <span className="chip">Importée ({task.source})</span>}
        </div>
      </div>
      <div className="g">
        <Panel id="fiche" title="Fiche" span={7}>
          <TaskEditor
            task={{
              id: task.id,
              title: task.title,
              notes: task.notes,
              status: task.status,
              importance: task.importance,
              contextId: task.contextId,
              categoryId: task.categoryId,
              projectId: task.projectId,
              dueOn: task.dueOn,
              dueTime: task.dueTime,
              plannedOn: task.plannedOn,
              estimateMinutes: task.estimateMinutes,
              waitingFor: task.waitingFor,
              heading: task.heading,
              recurrence: task.recurrence,
              recurrenceBasis: task.recurrenceBasis,
              isSubtask: Boolean(task.parentTaskId),
            }}
            contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
            categories={categories.map((c) => ({ id: c.id, label: c.label }))}
            projects={projects.map((p) => ({ id: p.id, label: p.parentTitle ? `${p.parentTitle} › ${p.title}` : p.title }))}
          />
        </Panel>
        <div className="s5 stack">
          <Panel id="sous-taches" title="Sous-tâches" span={12} aside={`${task.subtasksTotal - task.subtasksOpen}/${task.subtasksTotal}`}>
            <div className="stack">
              <TaskList tasks={subtasks.map(toTaskItem)} today={today} empty="Pas de sous-tâche." showProject={false} />
              <SubtaskForm parentId={task.id} />
            </div>
          </Panel>
          <Panel id="creneau" title="Créneau dans l'agenda" span={12}>
            {task.plannedOn && task.status !== "done" && task.status !== "cancelled" && (
              <UnplanButton taskId={task.id} plannedOn={task.plannedOn} />
            )}
            <PlanForm
              taskId={task.id}
              today={task.plannedOn ?? today}
              defaultMinutes={task.estimateMinutes ?? 30}
              calendars={calendars.filter((c) => c.writable && c.syncEnabled).map((c) => ({ id: c.id, label: c.displayName }))}
            />
            {task.status !== "done" && task.status !== "cancelled" && !task.recurrence && (
              <>
                <hr className="divider" />
                {links.some((link) => link.relation === "planned_in" && link.outgoing) ? (
                  <TaskToEventButton taskId={task.id} />
                ) : (
                  <div className="cluster">
                    <TaskToEventWindow taskId={task.id} today={task.plannedOn ?? today} estimateMinutes={task.estimateMinutes} />
                  </div>
                )}
              </>
            )}
          </Panel>
          <Panel id="liens" title="Liens" span={12}>
            <SourceLinks itemId={task.id} only="messages" />
            <LinkManager
              itemId={task.id}
              links={links.map((l) => ({ linkId: l.linkId, label: l.label, item: l.item }))}
              relations={RELATION_IDS.map((r) => ({ id: r, label: RELATIONS[r].label }))}
            />
          </Panel>
          <p className="tiny mono muted">
            Créée {formatDateTime(task.createdAt)} · modifiée {formatDateTime(task.updatedAt)}
            {task.completedAt && <> · terminée {formatDateTime(task.completedAt)}</>} ·{" "}
            <Link href={`/elements/${task.id}?brut=1`}>historique</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
