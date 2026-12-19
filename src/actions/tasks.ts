import { z } from "zod";
import { planTaskInCalendar, planTaskSchema, unplanTask } from "../automations/plan-task";
import { markMaintenanceDone } from "../domains/sport/equipment";
import { captureInputSchema, captureTask } from "../domains/tasks/capture";
import {
  archiveTask,
  createTask,
  createTaskLinkedTo,
  dueTimeNeedsDate,
  getTask,
  localDateSchema,
  postponeTask,
  setTaskStatus,
  taskFieldsSchema,
  taskPatchSchema,
  updateTask,
} from "../domains/tasks/tasks";
import { composeExtrasSchema, composeTask } from "../domains/tasks/compose";
import { defineAction } from "./action";

/**
 * Actions du module Tâches (lot 15). Les agents créent et modifient les
 * tâches seuls (ADR 0050) ; placer une tâche dans l'agenda le réorganise,
 * donc demande la validation d'Alex.
 */

export const createTaskAction = defineAction({
  name: "tasks.create",
  module: "taches",
  summary: "Créer une tâche (éventuellement reliée à un élément)",
  effect: "create",
  agents: "autonomous",
  // Une tâche saisie dans SYLAS a toujours la source « sylas » : l'import passe par son propre script.
  input: dueTimeNeedsDate(
    taskFieldsSchema.omit({ source: true, externalId: true }).extend({
      link: z.object({ itemId: z.uuid(), relation: z.enum(["prepares", "follows_up", "related"]) }).nullish(),
      // Le formulaire complet (17 décembre) : personnes requises et sous-tâches, toutes facultatives.
      people: composeExtrasSchema.shape.people,
      subtasks: composeExtrasSchema.shape.subtasks,
    }),
  ),
  run: ({ db, actor }, { link, people, subtasks, ...input }) =>
    link
      ? createTaskLinkedTo(db, input, link, actor)
      : people.length || subtasks.length
        ? composeTask(db, input, { people, subtasks }, actor)
        : createTask(db, input, actor),
});

export const captureTaskAction = defineAction({
  name: "tasks.capture",
  module: "taches",
  summary: "Capturer une tâche en une phrase (« Appeler le garage demain 9 h #perso »)",
  effect: "create",
  agents: "autonomous",
  tokenScopes: ["capture"],
  input: captureInputSchema.extend({
    via: z.enum(["shortcut", "quick-add"]),
    status: z.enum(["inbox", "todo"]).default("inbox"),
  }),
  run: ({ db, actor, principal }, { via, status, ...input }) =>
    // ADR 0015 : un jeton de capture n'ajoute qu'une tâche « à trier », quoi qu'il demande.
    captureTask(db, input, { via, actor, status: principal.kind === "token" ? "inbox" : status }),
});

export const updateTaskAction = defineAction({
  name: "tasks.update",
  module: "taches",
  summary: "Modifier une tâche ou changer son état (la cocher, la mettre en attente…)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: z.uuid(), patch: taskPatchSchema }),
  run: ({ db, actor }, { id, patch }) => updateTask(db, id, patch, actor),
});

/** Plan unique 22 : reporter une tâche à une date ; une tâche répétée ne déplace que cette occurrence. */
export const postponeTaskAction = defineAction({
  name: "tasks.postpone",
  module: "taches",
  summary: "Reporter une tâche (une tâche répétée garde le rythme de sa série)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: z.uuid(), to: localDateSchema }),
  run: ({ db, actor }, { id, to }) => postponeTask(db, id, to, actor),
});

export const archiveTaskAction = defineAction({
  name: "tasks.archive",
  module: "taches",
  summary: "Archiver une tâche et ses sous-tâches",
  effect: "delete",
  agents: "autonomous",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, { id }) => archiveTask(db, id, actor),
});

export const planTaskAction = defineAction({
  name: "tasks.plan",
  module: "taches",
  summary: "Placer une tâche dans un créneau de l'agenda",
  effect: "create",
  // ADR 0050 : réorganiser l'agenda se fait sur validation.
  agents: "validation",
  input: z.object({ id: z.uuid(), slot: planTaskSchema }),
  run: ({ db, actor }, { id, slot }) => planTaskInCalendar(db, id, slot, actor),
});

export const unplanTaskAction = defineAction({
  name: "tasks.unplan",
  module: "taches",
  summary: "Remettre une tâche au carnet (sans jour ; ses créneaux à venir sont retirés de l'agenda)",
  effect: "update",
  // ADR 0050 : réorganiser l'agenda se fait sur validation, comme placer une tâche.
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, { id }) => unplanTask(db, id, actor),
});

export const maintenanceDoneAction = defineAction({
  name: "sport.maintenance_done",
  module: "sport",
  summary: "Noter un entretien de matériel comme fait (et cocher sa tâche de rappel)",
  effect: "update",
  // Dire qu'un entretien est fait, c'est déclarer ce qu'Alex a fait : une IA le propose, il valide.
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  // Les deux écritures étaient faites l'une après l'autre ; elles partagent désormais la transaction de l'action.
  run: async ({ db, actor }, { id }) => {
    const { taskItemId } = await markMaintenanceDone(db, id, actor);
    if (taskItemId) {
      const task = await getTask(db, taskItemId);
      if (task && task.status !== "done" && task.status !== "cancelled") await setTaskStatus(db, taskItemId, "done", actor);
    }
  },
});
