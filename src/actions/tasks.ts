import { z } from "zod";
import { moveTaskDaySchema, moveTaskToDay, planTaskInCalendar, planTaskSchema, unplanTask } from "../automations/plan-task";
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
import {
  changeFocusSession,
  endFocusSession,
  focusChangeSchema,
  focusEndSchema,
  focusStartSchema,
  startFocusSession,
} from "../domains/tasks/focus";
import { legalReviewSchema, recordLegalReview } from "../domains/tasks/legal-review";
import { localDate } from "../lib/time";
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

/*
 * Plan unique 24 : les séances de concentration. Elles disent ce qu'Alex fait en ce moment et
 * retiennent ses notifications : une IA ne les commence ni ne les finit.
 */
export const startFocusAction = defineAction({
  name: "tasks.focus.start",
  module: "taches",
  summary: "Commencer une séance de concentration (une seule à la fois)",
  effect: "create",
  agents: "forbidden",
  input: focusStartSchema,
  run: ({ db, actor }, input) => startFocusSession(db, input, actor),
});

export const changeFocusAction = defineAction({
  name: "tasks.focus.change",
  module: "taches",
  summary: "Mettre en pause, reprendre ou prolonger de 10 minutes la séance de concentration",
  effect: "update",
  agents: "forbidden",
  input: focusChangeSchema.extend({ id: z.uuid() }),
  run: ({ db, actor }, { id, ...input }) => changeFocusSession(db, id, input, actor),
});

export const endFocusAction = defineAction({
  name: "tasks.focus.end",
  module: "taches",
  summary: "Finir la séance de concentration (« Terminé » coche aussi la tâche)",
  effect: "update",
  agents: "forbidden",
  input: focusEndSchema.extend({ id: z.uuid() }),
  run: ({ db, actor }, { id, ...input }) => endFocusSession(db, id, input, actor),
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

export const moveTaskDayAction = defineAction({
  name: "tasks.move_day",
  module: "taches",
  summary: "Changer le jour prévu d'une tâche (hors de sa période de flow, ses créneaux à venir retirés)",
  effect: "update",
  // ADR 0050 : réorganiser l'agenda se fait sur validation, comme placer une tâche.
  agents: "validation",
  input: z.object({ id: z.uuid(), date: moveTaskDaySchema.shape.date }),
  run: ({ db, actor }, { id, date }) => moveTaskToDay(db, id, { date }, actor),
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

/**
 * Veille légale (ADR 0084) : l'agent qui a fait le contrôle de janvier le note. Seul : cela n'écrit aucun
 * montant, seulement qu'un passage a eu lieu, et prévient Alex. Les modifications, elles, restent sur validation.
 */
export const recordLegalReviewAction = defineAction({
  name: "tasks.legal_review.record",
  module: "taches",
  summary: "Noter qu'un contrôle de la veille légale a été fait (année, modifications proposées, repères pas encore publiés, non vérifiés)",
  effect: "create",
  agents: "autonomous",
  input: legalReviewSchema,
  run: ({ db, actor }, input) => recordLegalReview(db, input, actor, localDate()),
});
