import type { Task } from "@/domains/tasks/tasks";
import { describeRecurrence } from "@/domains/tasks/recurrence-rules";
import type { TaskItem } from "./task-list";

/** Une tâche du cœur → les seuls champs dont l'interface a besoin (sérialisables). */
export function toTaskItem(task: Task): TaskItem {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    importance: task.importance,
    dueOn: task.dueOn,
    dueTime: task.dueTime,
    plannedOn: task.plannedOn,
    contextLabel: task.contextLabel,
    contextColor: task.contextColor,
    projectId: task.projectId,
    projectTitle: task.projectTitle,
    parentTitle: task.parentTitle,
    categoryLabel: task.categoryLabel,
    waitingFor: task.waitingFor,
    recurrenceLabel: task.recurrence ? describeRecurrence(task.recurrence) : null,
    heading: task.heading,
    subtasksOpen: task.subtasksOpen,
    subtasksTotal: task.subtasksTotal,
    estimateMinutes: task.estimateMinutes,
    urgencyLevel: task.urgencyLevel,
    contextId: task.contextId,
  };
}
