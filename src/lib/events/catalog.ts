import { z } from "zod";

/**
 * Catalogue des événements du journal (ADR 0005).
 *
 * Chaque type d'événement a un schéma Zod pour sa charge utile : on ne peut
 * pas écrire un événement mal formé, et les consommateurs (notifications,
 * automatisations du lot 2) savent exactement ce qu'ils lisent.
 *
 * Nommer un nouveau type `domaine.verbe_au_passe` et l'ajouter ici. Ne jamais
 * changer le sens d'un type existant : en créer un nouveau (les anciens
 * événements restent dans le journal pour toujours).
 *
 * Une charge utile décrit CE QUI S'EST PASSÉ, jamais le contenu : pas de titre,
 * de corps de mail ni de donnée de santé. Le journal garde les événements
 * pour toujours ; le titre d'un élément se lit dans `items` par jointure et
 * disparaît avec lui.
 */
const id = z.string().min(1);
const taskStatus = z.enum(["inbox", "todo", "in_progress", "waiting", "someday", "done", "cancelled"]);
const calendarOperation = z.enum(["create", "update", "delete"]);

export const EVENT_SCHEMAS = {
  "item.created": z.object({ kind: z.string(), source: z.string() }),
  "item.updated": z.object({ fields: z.array(z.string()) }),
  "item.archived": z.object({}),
  "link.created": z.object({ linkId: id, fromItemId: id, toItemId: id, relation: z.string() }),
  "link.deleted": z.object({ linkId: id, fromItemId: id, toItemId: id, relation: z.string() }),
  "connector.sync_succeeded": z.object({
    connectorId: id,
    created: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    durationMs: z.number().int().nonnegative(),
  }),
  "connector.sync_failed": z.object({ connectorId: id, error: z.string(), consecutiveFailures: z.number().int() }),
  "system.check_changed": z.object({
    check: z.string(),
    from: z.enum(["ok", "warning", "critical", "unknown"]),
    to: z.enum(["ok", "warning", "critical", "unknown"]),
    message: z.string(),
  }),
  "module.toggled": z.object({ moduleId: id, enabled: z.boolean() }),
  "notification.created": z.object({
    notificationId: id,
    level: z.enum(["info", "success", "warning", "critical"]),
  }),
  // Lot 1 · Tâches
  "task.status_changed": z.object({ from: taskStatus, to: taskStatus }),
  "task.completed": z.object({ recurring: z.boolean(), nextTaskId: id.nullable() }),
  "task.captured": z.object({ via: z.enum(["shortcut", "quick-add"]) }),
  // Lot 1 · Agenda (boîte d'envoi vers Apple Calendar, ADR 0014)
  "calendar.change_queued": z.object({ operation: calendarOperation }),
  "calendar.change_pushed": z.object({ operation: calendarOperation }),
  "calendar.change_conflicted": z.object({
    operation: calendarOperation,
    reason: z.enum(["modified_remotely", "deleted_remotely", "read_only"]),
  }),
  "calendar.change_failed": z.object({ operation: calendarOperation, attempts: z.number().int().nonnegative() }),
  // Lot 1 · Automatisations du lot (modèles de préparation, échéances récurrentes)
  "automation.template_applied": z.object({ templateId: id, tasksCreated: z.number().int().nonnegative() }),
  "automation.deadline_task_created": z.object({ deadlineId: id, dueOn: z.string() }),
  // Lot 1 · Import Notion (scripts/import-notion.ts)
  "import.notion_completed": z.object({
    projects: z.number().int().nonnegative(),
    tasks: z.number().int().nonnegative(),
    goals: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
  }),
} as const;

export type EventType = keyof typeof EVENT_SCHEMAS;
export type EventPayload<T extends EventType> = z.infer<(typeof EVENT_SCHEMAS)[T]>;

/** Libellés lisibles du journal dans l'interface. */
export const EVENT_LABELS: Record<EventType, string> = {
  "item.created": "Élément créé",
  "item.updated": "Élément modifié",
  "item.archived": "Élément archivé",
  "link.created": "Lien ajouté",
  "link.deleted": "Lien retiré",
  "connector.sync_succeeded": "Synchronisation réussie",
  "connector.sync_failed": "Synchronisation en échec",
  "system.check_changed": "Santé du système",
  "module.toggled": "Module activé ou coupé",
  "notification.created": "Notification",
  "task.status_changed": "Tâche : état changé",
  "task.completed": "Tâche faite",
  "task.captured": "Tâche capturée",
  "calendar.change_queued": "Agenda : changement à envoyer",
  "calendar.change_pushed": "Agenda : changement envoyé",
  "calendar.change_conflicted": "Agenda : conflit",
  "calendar.change_failed": "Agenda : envoi en échec",
  "automation.template_applied": "Modèle de tâches appliqué",
  "automation.deadline_task_created": "Échéance récurrente : tâche créée",
  "import.notion_completed": "Import Notion",
};

export function isEventType(value: string): value is EventType {
  return Object.hasOwn(EVENT_SCHEMAS, value);
}
