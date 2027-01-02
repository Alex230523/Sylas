import { z } from "zod";
import { calendarUpdateSchema, updateCalendar } from "../domains/calendar/calendars";
import {
  conflictChoiceSchema,
  createLocalEvent,
  deleteLocalEvent,
  deleteOccurrence,
  eventInputSchema,
  eventPatchSchema,
  occurrenceDeleteSchema,
  resolveConflict,
  updateLocalEvent,
} from "../domains/calendar/events";
import { followAgenda } from "../domains/sport/goal-links";
import {
  archiveFlowBlock,
  assignTaskToFlow,
  createFlowBlock,
  flowAssignSchema,
  flowBlockPatchSchema,
  flowBlockSchema,
  removeTaskFromFlow,
  updateFlowBlock,
} from "../domains/calendar/flow";
import { eventContextSchema, eventHabitSchema, linkEventHabit, setEventContext } from "../domains/calendar/event-links";
import { retryOutboxEntry } from "../domains/calendar/outbox";
import {
  acceptOverlap,
  dismissOverlapSuggestion,
  overlapAcceptSchema,
  overlapReactivateSchema,
  reactivateOverlap,
} from "../domains/calendar/overlaps";
import {
  archivePlace,
  commuteModeSchema,
  createPlace,
  placeInputSchema,
  placePatchSchema,
  removeCommute,
  setCommuteMode,
  updatePlace,
} from "../domains/calendar/places";
import { calendarShareSchema, setCalendarShared } from "../domains/calendar/shared-calendar";
import { deadlineInputSchema, deleteDeadline, saveDeadline } from "../domains/tasks/deadlines";
import { eventToTask, taskToEvent } from "../automations/event-task";
import { planTaskSchema } from "../automations/plan-task";
import { defineAction } from "./action";

/**
 * Actions de l'agenda (lot 15) et des échéances récurrentes. Ce qui change
 * l'agenda d'Alex — un événement, un calendrier, un conflit tranché —
 * demande sa validation quand une IA le propose (ADR 0050 : « réorganiser
 * l'agenda », « changer un réglage »). Relancer un envoi en échec ne décide
 * rien de neuf : l'IA peut le faire seule. Une échéance récurrente fabrique
 * des tâches : la créer ou la modifier suit la règle des tâches, la retirer
 * demande la validation.
 */

const id = z.uuid();

export const createEventAction = defineAction({
  name: "calendar.event.create",
  module: "agenda",
  summary: "Créer un événement (il part ensuite vers Apple Calendar)",
  effect: "create",
  agents: "validation",
  input: eventInputSchema,
  run: ({ db, actor }, input) => createLocalEvent(db, input, actor),
});

export const updateEventAction = defineAction({
  name: "calendar.event.update",
  module: "agenda",
  summary: "Modifier un événement (une série : titre, lieu et notes seulement)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: eventPatchSchema }),
  run: async ({ db, actor }, input) => {
    const event = await updateLocalEvent(db, input.id, input.patch, actor);
    // Le jour d'une course déplacé dans l'agenda : son objectif suit (29/12/2026).
    if (input.patch.startDate !== undefined) await followAgenda(db, actor);
    return event;
  },
});

/**
 * Plan unique 03 : la casquette d'un rendez-vous choisie par Alex, prioritaire sur celle de son calendrier
 * et sur le rangement par cercle. Rien ne part vers Apple Calendar.
 */
export const setEventContextAction = defineAction({
  name: "calendar.event.set_context",
  module: "agenda",
  summary: "Choisir la casquette d'un événement (Couple, Famille, Amis, un projet…), sans rien envoyer à Apple Calendar",
  effect: "update",
  agents: "validation",
  input: z.object({ id, contextId: eventContextSchema.shape.contextId }),
  run: ({ db, actor }, input) => setEventContext(db, input.id, { contextId: input.contextId }, actor),
});

/** Plan unique 03 : relier un rendez-vous à une habitude (le titre ne fait plus qu'une suggestion). */
export const linkEventHabitAction = defineAction({
  name: "calendar.event.link_habit",
  module: "agenda",
  summary: "Relier un événement à une habitude, ou défaire le lien",
  effect: "update",
  agents: "validation",
  input: z.object({ id, habitId: eventHabitSchema.shape.habitId }),
  run: ({ db, actor }, input) => linkEventHabit(db, input.id, { habitId: input.habitId }, actor),
});

export const deleteEventAction = defineAction({
  name: "calendar.event.delete",
  module: "agenda",
  summary: "Supprimer un événement, dans Apple Calendar aussi (une série : toute la série)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => deleteLocalEvent(db, input.id, actor),
});

export const eventToTaskAction = defineAction({
  name: "calendar.event.to_task",
  module: "agenda",
  summary: "Transformer un événement en tâche (il reste en place et devient son créneau)",
  effect: "update",
  // ADR 0050 : réorganiser l'agenda se fait sur validation.
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => eventToTask(db, input.id, actor),
});

export const taskToEventAction = defineAction({
  name: "tasks.to_event",
  module: "agenda",
  summary: "Transformer une tâche en événement (son créneau redevient un événement ; la tâche est archivée, jamais supprimée)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, slot: planTaskSchema.nullish() }),
  run: ({ db, actor }, input) => taskToEvent(db, input.id, input.slot, actor),
});

export const deleteOccurrenceAction = defineAction({
  name: "calendar.occurrence.delete",
  module: "agenda",
  summary: "Supprimer une date d'une série, cette date et les suivantes, ou toute la série",
  effect: "delete",
  agents: "validation",
  input: occurrenceDeleteSchema.extend({ id }),
  run: ({ db, actor }, { id: eventId, ...input }) => deleteOccurrence(db, eventId, input, actor),
});

export const resolveConflictAction = defineAction({
  name: "calendar.conflict.resolve",
  module: "agenda",
  summary: "Trancher un conflit avec Apple Calendar (garder sa version ou celle de SYLAS)",
  effect: "update",
  agents: "validation",
  input: conflictChoiceSchema.extend({ eventId: id }),
  run: async ({ db, actor }, { eventId, ...input }) => {
    await resolveConflict(db, eventId, input, actor);
  },
});

export const retryOutboxAction = defineAction({
  name: "calendar.outbox.retry",
  module: "agenda",
  summary: "Relancer un envoi vers Apple Calendar passé « en échec »",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: z.string().regex(/^\d{1,18}$/) }),
  run: ({ db, actor, meta }, input) => retryOutboxEntry(db, input.id, actor, meta),
});

export const updateCalendarAction = defineAction({
  name: "calendar.calendar.update",
  module: "agenda",
  summary: "Régler un calendrier (contexte, synchronisation, calendrier par défaut)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, settings: calendarUpdateSchema }),
  run: ({ db, actor, meta }, input) => updateCalendar(db, input.id, input.settings, actor, meta),
});

/** Lot 16 : ce que voient les proches ne se décide que par Alex, avec une connexion récente. */
export const shareCalendarAction = defineAction({
  name: "calendar.calendar.share",
  module: "agenda",
  summary: "Partager un calendrier avec les proches (espace « Calendrier »), ou le reprendre",
  effect: "update",
  agents: "forbidden",
  recentAuth: true,
  input: calendarShareSchema,
  run: ({ db, actor, meta }, input) => setCalendarShared(db, input, actor, meta),
});

export const createDeadlineAction = defineAction({
  name: "tasks.deadline.create",
  module: "taches",
  summary: "Ajouter une échéance récurrente (elle crée ses tâches à l'avance)",
  effect: "create",
  agents: "autonomous",
  input: deadlineInputSchema,
  run: ({ db, actor }, input) => saveDeadline(db, null, input, actor),
});

export const updateDeadlineAction = defineAction({
  name: "tasks.deadline.update",
  module: "taches",
  summary: "Modifier une échéance récurrente",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, deadline: deadlineInputSchema }),
  run: ({ db, actor }, input) => saveDeadline(db, input.id, input.deadline, actor),
});

export const deleteDeadlineAction = defineAction({
  name: "tasks.deadline.delete",
  module: "taches",
  summary: "Retirer une échéance récurrente (les tâches déjà créées restent)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => deleteDeadline(db, input.id, actor),
});

// ── Périodes de flow (17 décembre 2026) ───────────────────────────────────
// Une période ne touche pas Apple Calendar ; y ranger une tâche ou l'en
// sortir ne décide rien de grave (l'IA peut le faire seule), créer ou
// retirer une période change la semaine d'Alex : sa validation.

export const createFlowBlockAction = defineAction({
  name: "calendar.flow.create",
  module: "agenda",
  summary: "Créer une période de flow (bloc récurrent de travail concentré, gardé dans SYLAS)",
  effect: "create",
  agents: "validation",
  input: flowBlockSchema,
  run: ({ db, actor }, input) => createFlowBlock(db, input, actor),
});

export const updateFlowBlockAction = defineAction({
  name: "calendar.flow.update",
  module: "agenda",
  summary: "Modifier une période de flow",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: flowBlockPatchSchema }),
  run: ({ db, actor }, input) => updateFlowBlock(db, input.id, input.patch, actor),
});

export const archiveFlowBlockAction = defineAction({
  name: "calendar.flow.archive",
  module: "agenda",
  summary: "Retirer une période de flow (ses tâches retournent au carnet)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveFlowBlock(db, input.id, actor),
});

export const assignFlowTaskAction = defineAction({
  name: "calendar.flow.assign",
  module: "agenda",
  summary: "Ranger une tâche dans une période de flow, un jour donné",
  effect: "update",
  agents: "autonomous",
  input: flowAssignSchema,
  run: ({ db, actor }, input) => assignTaskToFlow(db, input, actor),
});

export const removeFlowTaskAction = defineAction({
  name: "calendar.flow.remove",
  module: "agenda",
  summary: "Sortir une tâche de sa période de flow (elle garde son jour)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ taskId: id }),
  run: ({ db, actor }, input) => removeTaskFromFlow(db, input.taskId, actor),
});

// ── Chevauchements acceptés (plan unique 15) ──────────────────────────────
// Accepter un chevauchement, c'est la décision d'Alex sur son propre emploi du temps :
// une IA le propose, Alex valide.
export const acceptOverlapAction = defineAction({
  name: "calendar.overlap.accept",
  module: "agenda",
  summary: "Garder deux rendez-vous qui se chevauchent, cette fois (cette paire seulement)",
  effect: "create",
  agents: "validation",
  input: overlapAcceptSchema,
  run: ({ db, actor }, input) => acceptOverlap(db, input, actor),
});

export const reactivateOverlapAction = defineAction({
  name: "calendar.overlap.reactivate",
  module: "agenda",
  summary: "Réactiver l'alerte d'un chevauchement accepté",
  effect: "delete",
  agents: "autonomous",
  input: overlapReactivateSchema,
  run: ({ db, actor }, input) => reactivateOverlap(db, input, actor),
});

// Plan unique 16 : ignorer une proposition ne change rien à l'agenda ni aux alertes ; une IA peut le faire.
export const dismissOverlapSuggestionAction = defineAction({
  name: "calendar.overlap.dismiss_suggestion",
  module: "agenda",
  summary: "Ignorer la proposition de SYLAS pour deux rendez-vous qui se chevauchent (le chevauchement reste signalé)",
  effect: "create",
  agents: "autonomous",
  input: overlapAcceptSchema,
  run: ({ db, actor }, input) => dismissOverlapSuggestion(db, input, actor),
});

// Trajets et lieux (ADR 0085). Un lieu fréquent est un réglage de l'agenda d'Alex : une IA le propose, Alex valide.
export const createPlaceAction = defineAction({
  name: "calendar.place.create",
  module: "agenda",
  summary: "Ajouter un lieu fréquent (domicile, travail, salle…)",
  effect: "create",
  agents: "validation",
  input: placeInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createPlace(db, input, actor) }),
});

export const updatePlaceAction = defineAction({
  name: "calendar.place.update",
  module: "agenda",
  summary: "Modifier un lieu fréquent (nom, genre, adresse)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: placePatchSchema }),
  run: ({ db, actor }, input) => updatePlace(db, input.id, input.patch, actor),
});

export const archivePlaceAction = defineAction({
  name: "calendar.place.archive",
  module: "agenda",
  summary: "Retirer un lieu fréquent (ses trajets mesurés ne s'affichent plus)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archivePlace(db, input.id, actor),
});

// Dire comment un trajet a été fait ne change que la lecture des durées : une IA peut le faire seule.
export const setCommuteModeAction = defineAction({
  name: "calendar.commute.set_mode",
  module: "agenda",
  summary: "Dire comment un trajet mesuré a été fait (vélo, transports, à pied, voiture, train)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, mode: commuteModeSchema.shape.mode }),
  run: ({ db, actor }, input) => setCommuteMode(db, input.id, { mode: input.mode }, actor),
});

export const removeCommuteAction = defineAction({
  name: "calendar.commute.remove",
  module: "agenda",
  summary: "Retirer un trajet mal mesuré (il ne compte plus dans la durée habituelle)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeCommute(db, input.id, actor),
});
