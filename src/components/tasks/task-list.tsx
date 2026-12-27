"use client";

import Link from "@/components/link";
import type { CSSProperties, DragEvent } from "react";
import { formatDay, formatDue, formatMinutes } from "../format";
import { confetti, pop } from "../effects";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useInstant } from "../use-instant";

/**
 * Liste de tâches : case à cocher (faite / à refaire), titre vers la fiche,
 * puces (contexte, échéance, catégorie, répétition, sous-tâches) et niveau
 * d'urgence. Dans la vue « À trier », deux boutons rangent la tâche d'un clic.
 * Avec `draggable`, chaque ligne peut être glissée dans un créneau de l'agenda.
 */
export type TaskItem = {
  id: string;
  title: string;
  status: string;
  importance: number;
  dueOn: string | null;
  dueTime: string | null;
  plannedOn: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  projectId: string | null;
  projectTitle: string | null;
  parentTitle: string | null;
  categoryLabel: string | null;
  waitingFor: string | null;
  recurrenceLabel: string | null;
  heading: string | null;
  subtasksOpen: number;
  subtasksTotal: number;
  estimateMinutes: number | null;
  urgencyLevel: "basse" | "moyenne" | "haute" | "critique";
  /** Contexte de la tâche : la page Aujourd'hui filtre par casquette sur `data-hat`. */
  contextId?: string | null;
};

const LEVEL_LABEL: Record<TaskItem["urgencyLevel"], string> = { basse: "Basse", moyenne: "Moyenne", haute: "Haute", critique: "Critique" };

export function TaskList({
  tasks,
  today,
  empty,
  showProject = true,
  triage = false,
  draggable = false,
}: {
  tasks: TaskItem[];
  today: string;
  empty: string;
  showProject?: boolean;
  triage?: boolean;
  draggable?: boolean;
}) {
  // `writing` et non `busy` : les cases se cochent à la suite, sans attendre la relecture de la page.
  const { writing: busy, error, run } = useAction();
  // La case répond tout de suite ; le serveur confirme derrière, un échec la remet comme elle était.
  const instant = useInstant<string>(tasks);

  if (!tasks.length) return <p className="empty">{empty}</p>;

  const setStatus = async (task: TaskItem, status: string) => {
    instant.choose(task.id, status);
    const ok = await run(() => api(`/api/tasks/${task.id}`, { method: "PATCH", body: { status } }));
    if (!ok) instant.undo(task.id);
    return ok;
  };

  return (
    <div className="stack">
      <Feedback error={error} />
      <ul className="task-list">
        {tasks.map((task) => {
          const status = instant.value(task.id, task.status);
          const done = status === "done" || status === "cancelled";
          const due = task.dueOn ? formatDue(task.dueOn, task.dueTime, today) : null;
          return (
            <li
              key={task.id}
              className="task"
              data-done={done || undefined}
              data-hat={task.contextId === undefined ? undefined : (task.contextId ?? "")}
              draggable={draggable && !done ? true : undefined}
              onDragStart={
                draggable
                  ? (event: DragEvent<HTMLLIElement>) => {
                      event.dataTransfer.setData("application/x-sylas-task", task.id);
                      event.dataTransfer.effectAllowed = "copy";
                    }
                  : undefined
              }
            >
              <button
                type="button"
                className="check"
                aria-pressed={done}
                aria-label={done ? `Remettre « ${task.title} » à faire` : `Marquer « ${task.title} » comme faite`}
                disabled={busy}
                onClick={(event) => {
                  const place = event.currentTarget.getBoundingClientRect();
                  if (!done) pop(event.currentTarget.firstElementChild);
                  void setStatus(task, done ? "todo" : "done").then((ok) => ok && !done && confetti(place));
                }}
              >
                <span aria-hidden="true">{done ? "✓" : ""}</span>
              </button>
              <div className="task-main">
                <Link href={`/taches/${task.id}`} className="task-title">
                  {task.title}
                </Link>
                <div className="task-meta">
                  {task.contextLabel && (
                    <span className="chip" data-color="" style={{ "--chip": task.contextColor ?? undefined } as CSSProperties}>
                      {task.contextLabel}
                    </span>
                  )}
                  {due && (
                    <span className="due" data-tone={due.tone}>
                      {due.label}
                    </span>
                  )}
                  {task.plannedOn && task.plannedOn !== task.dueOn && (
                    <span className="tiny mono muted">prévue {formatDay(task.plannedOn)}</span>
                  )}
                  {task.categoryLabel && <span className="tiny mono muted">@{task.categoryLabel}</span>}
                  {showProject && task.projectTitle && <span className="tiny mono muted">▸ {task.projectTitle}</span>}
                  {task.parentTitle && <span className="tiny mono muted">↳ {task.parentTitle}</span>}
                  {task.heading && !showProject && <span className="tiny mono muted">{task.heading}</span>}
                  {task.recurrenceLabel && <span className="tiny mono muted">↻ {task.recurrenceLabel}</span>}
                  {task.subtasksTotal > 0 && (
                    <span className="tiny mono muted">
                      {task.subtasksTotal - task.subtasksOpen}/{task.subtasksTotal} sous-tâches
                    </span>
                  )}
                  {task.estimateMinutes && <span className="tiny mono muted">~{formatMinutes(task.estimateMinutes)}</span>}
                  {task.waitingFor && <span className="tiny mono muted">attend : {task.waitingFor}</span>}
                </div>
              </div>
              {triage ? (
                <div className="cluster">
                  <button type="button" className="btn small" disabled={busy} onClick={() => setStatus(task, "todo")}>
                    À faire
                  </button>
                  <button type="button" className="btn small" disabled={busy} onClick={() => setStatus(task, "someday")}>
                    Un jour
                  </button>
                </div>
              ) : (
                !done && (
                  <span className="level" data-level={task.urgencyLevel} title={`Urgence ${LEVEL_LABEL[task.urgencyLevel].toLowerCase()}`}>
                    {LEVEL_LABEL[task.urgencyLevel]}
                  </span>
                )
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
