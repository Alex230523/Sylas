import { z } from "zod";
import { AppError } from "../lib/errors";
import {
  addMaintenance,
  archiveMaintenance,
  equipmentInputSchema,
  equipmentLinkSchema,
  linkEquipmentInventory,
  maintenanceInputSchema,
  retireEquipment,
  saveEquipment,
  updateMaintenance,
} from "../domains/sport/equipment";
import { inscribeSportGoal } from "../domains/halloffame/trophies";
import {
  confirmGoalResult,
  confirmResultSchema,
  createGoal,
  evaluateGoals,
  goalInputSchema,
  goalPatchSchema,
  removeGoal,
  setGoalStatus,
  setGoalStep,
  updateGoal,
} from "../domains/sport/goals";
import { applyRoutineLoads } from "../domains/sport/routine-loads";
import { decideAdviceSchema, decideWeekAdvice, forgetAdviceHistory } from "../domains/sport/advisor";
import { linkGoalMail, placeRaceInAgenda, raceEventOf, removeRaceEvent, syncRaceEvent, unlinkGoalMail } from "../domains/sport/goal-links";
import {
  archiveExercise,
  archiveRoutine,
  archiveSkill,
  createExercise,
  createRoutine,
  createSkill,
  duplicateRoutine,
  exerciseInputSchema,
  setExerciseStar,
  moveRoutine,
  routineExercisesSchema,
  routineInputSchema,
  setRoutineExercises,
  updateExercise,
  setSkillStep,
  skillInputSchema,
  skillStepSchema,
  sportSettingsSchema,
  updateRoutine,
  updateSkill,
  updateSportSettings,
} from "../domains/sport/plan";
import {
  confirmWorkout,
  createManualWorkout,
  dismissWorkout,
  manualWorkoutSchema,
  removeWorkout,
  updateWorkout,
  workoutPatchSchema,
} from "../domains/sport/workouts";
import { addSet, removeSet, setInputSchema, setPatchSchema, updateSet } from "../domains/sport/sets";
import {
  cancelPlannedSchema,
  cancelPlannedSession,
  completePlannedSession,
  planSession,
  planSessionSchema,
  shiftPlannedSchema,
  shiftPlannedSession,
} from "../domains/sport/planning";
import {
  archiveRunTemplate,
  createRunTemplate,
  createRunTemplateFromPreset,
  runTemplateInputSchema,
  updateRunTemplate,
} from "../domains/sport/run-templates";
import { RUN_KIND_IDS } from "../domains/sport/running";
import { companionsSchema, groupTrek, setCompanions, splitTrek, trekGroupSchema } from "../domains/sport/treks";
import { applyWeek, applyWeekSchema } from "../domains/sport/coach-store";
import { defineAction, keyringOf } from "./action";
import { activityFileInputSchema, importActivityFile } from "../domains/sport/activity-files";
import { archiveBatchInput, importArchiveBatch } from "../domains/sport/strava-archive-import";

/**
 * Actions du sport (lot 15 ; « entretien fait » est dans `tasks.ts`).
 * ADR 0050 :
 * - préparer — rotation, compétences, matériel et entretiens — une IA le
 *   fait seule, comme un coach ;
 * - les objectifs d'Alex, ses réglages et tout retrait attendent sa
 *   validation ;
 * - déclarer une séance à sa place (en ajouter une, confirmer ou écarter une
 *   séance détectée) est interdit : ce serait dire en son nom ce qu'il a fait.
 */

const id = z.uuid();

export const createRoutineAction = defineAction({
  name: "sport.routine.create",
  module: "sport",
  summary: "Ajouter une séance type à la rotation",
  effect: "create",
  agents: "autonomous",
  input: routineInputSchema,
  run: ({ db, actor }, input) => createRoutine(db, input, actor),
});

export const updateRoutineAction = defineAction({
  name: "sport.routine.update",
  module: "sport",
  summary: "Modifier une séance type de la rotation",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, routine: routineInputSchema }),
  run: ({ db, actor }, input) => updateRoutine(db, input.id, input.routine, actor),
});

export const moveRoutineAction = defineAction({
  name: "sport.routine.move",
  module: "sport",
  summary: "Changer l'ordre de la rotation",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, direction: z.enum(["up", "down"]) }),
  run: ({ db, actor }, input) => moveRoutine(db, input.id, input.direction, actor),
});

export const archiveRoutineAction = defineAction({
  name: "sport.routine.archive",
  module: "sport",
  summary: "Retirer une séance type de la rotation",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveRoutine(db, input.id, actor),
});

// Plan unique 40 : la bibliothèque d'exercices et le détail des séances types. Préparer le
// plan est le travail d'un coach (une IA le fait seule) ; retirer attend la validation d'Alex.
export const duplicateRoutineAction = defineAction({
  name: "sport.routine.duplicate",
  module: "sport",
  summary: "Dupliquer une séance type (exercices compris) à la fin de la rotation",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id }),
  run: ({ db, actor }, input) => duplicateRoutine(db, input.id, actor),
});

export const setRoutineExercisesAction = defineAction({
  name: "sport.routine.exercises",
  module: "sport",
  summary: "Enregistrer les exercices d'une séance type (séries, cible, charge, repos, consignes)",
  effect: "update",
  agents: "autonomous",
  input: routineExercisesSchema.extend({ id }),
  run: ({ db, actor }, input) => setRoutineExercises(db, input.id, { exercises: input.exercises }, actor),
});

export const createExerciseAction = defineAction({
  name: "sport.exercise.create",
  module: "sport",
  summary: "Ajouter un exercice à la bibliothèque",
  effect: "create",
  agents: "autonomous",
  input: exerciseInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createExercise(db, input, actor) }),
});

export const updateExerciseAction = defineAction({
  name: "sport.exercise.update",
  module: "sport",
  summary: "Modifier un exercice de la bibliothèque",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, exercise: exerciseInputSchema }),
  run: ({ db, actor }, input) => updateExercise(db, input.id, input.exercise, actor),
});

export const starExerciseAction = defineAction({
  name: "sport.exercise.star",
  module: "sport",
  summary: "Poser ou retirer l'étoile d'un exercice (ceux qu'Alex connaît, proposés en premier)",
  effect: "update",
  // L'étoile dit ce qu'Alex connaît : un agent la propose, Alex la valide.
  agents: "validation",
  input: z.object({ id, starred: z.boolean() }),
  run: ({ db, actor }, input) => setExerciseStar(db, input.id, input.starred, actor),
});

export const archiveExerciseAction = defineAction({
  name: "sport.exercise.archive",
  module: "sport",
  summary: "Retirer un exercice de la bibliothèque",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveExercise(db, input.id, actor),
});

// Plan unique 41 : les séries faites. Les saisir, c'est déclarer ce qu'Alex a fait : interdit aux agents.
export const addSetAction = defineAction({
  name: "sport.set.add",
  module: "sport",
  summary: "Noter une série faite pendant une séance",
  effect: "create",
  agents: "forbidden",
  input: setInputSchema.extend({ workoutId: id }),
  run: async ({ db, actor }, { workoutId, ...set }) => ({ id: await addSet(db, workoutId, set, actor) }),
});

export const updateSetAction = defineAction({
  name: "sport.set.update",
  module: "sport",
  summary: "Corriger une série, ou ne plus la compter",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id, set: setPatchSchema }),
  run: ({ db, actor }, input) => updateSet(db, input.id, input.set, actor),
});

export const removeSetAction = defineAction({
  name: "sport.set.remove",
  module: "sport",
  summary: "Retirer une série saisie par erreur",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeSet(db, input.id, actor),
});

// Plan unique 42 : modèles de sortie (préparés comme le reste du plan) et séances planifiées dans l'agenda.
export const createRunTemplateAction = defineAction({
  name: "sport.run_template.create",
  module: "sport",
  summary: "Ajouter un modèle de sortie de course (footing, fractionné, tempo, sortie longue)",
  effect: "create",
  agents: "autonomous",
  input: runTemplateInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createRunTemplate(db, input, actor) }),
});

export const presetRunTemplateAction = defineAction({
  name: "sport.run_template.preset",
  module: "sport",
  summary: "Créer un modèle de sortie de départ, à ajuster",
  effect: "create",
  agents: "autonomous",
  input: z.object({ kind: z.enum(RUN_KIND_IDS) }),
  run: async ({ db, actor }, input) => ({ id: await createRunTemplateFromPreset(db, input.kind, actor) }),
});

export const updateRunTemplateAction = defineAction({
  name: "sport.run_template.update",
  module: "sport",
  summary: "Modifier un modèle de sortie (blocs, durée ou distance, récupération)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, template: runTemplateInputSchema }),
  run: ({ db, actor }, input) => updateRunTemplate(db, input.id, input.template, actor),
});

export const archiveRunTemplateAction = defineAction({
  name: "sport.run_template.archive",
  module: "sport",
  summary: "Retirer un modèle de sortie",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveRunTemplate(db, input.id, actor),
});

// Un rendez-vous part vers Apple Calendar : comme créer un événement, une IA propose et Alex valide.
export const planSessionAction = defineAction({
  name: "sport.session.plan",
  module: "sport",
  summary: "Planifier une séance dans l'agenda (une fois, ou chaque semaine)",
  effect: "create",
  agents: "validation",
  input: planSessionSchema,
  run: ({ db, actor }, input) => planSession(db, input, actor),
});

export const cancelPlannedSessionAction = defineAction({
  name: "sport.session.cancel",
  module: "sport",
  summary: "Annuler une séance prévue (ou la suite de sa série) et son rendez-vous",
  effect: "delete",
  agents: "validation",
  input: cancelPlannedSchema.extend({ id }),
  run: ({ db, actor }, input) => cancelPlannedSession(db, input.id, { scope: input.scope }, actor),
});

// Décaler déplace un rendez-vous de l'agenda d'Alex : un agent le propose, Alex valide.
export const shiftPlannedSessionAction = defineAction({
  name: "sport.session.shift",
  module: "sport",
  summary: "Décaler une séance prévue à un autre jour, avec son rendez-vous (même heure, même durée)",
  effect: "update",
  agents: "validation",
  input: shiftPlannedSchema.extend({ id }),
  run: ({ db, actor }, input) => shiftPlannedSession(db, input.id, { date: input.date }, actor),
});

// Accepter une proposition du conseiller déplace ou inscrit une séance dans l'agenda d'Alex ; la refuser écrit
// dans son historique. Le conseiller, c'est déjà une machine qui propose : la décision reste à Alex seul.
export const decideAdviceAction = defineAction({
  name: "sport.advice.decide",
  module: "sport",
  summary: "Accepter ou refuser des propositions du conseiller de la semaine",
  effect: "update",
  agents: "forbidden",
  input: decideAdviceSchema,
  run: (ctx, input) => decideWeekAdvice(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const forgetAdviceAction = defineAction({
  name: "sport.advice.forget",
  module: "sport",
  summary: "Effacer un conseil de l'historique du conseiller, ou tout l'historique",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.union([z.uuid(), z.literal("all")]) }),
  run: ({ db, actor }, input) => forgetAdviceHistory(db, input.id, actor),
});

// Écrire dans une séance type les charges proposées par la règle de progression : le plan d'Alex change pour
// toutes les fois suivantes, c'est sa décision.
export const applyRoutineLoadsAction = defineAction({
  name: "sport.routine.apply_loads",
  module: "sport",
  summary: "Écrire dans une séance type les charges proposées par la règle de progression",
  effect: "update",
  agents: "forbidden",
  input: z.strictObject({ id }),
  run: (ctx, input) => applyRoutineLoads(ctx.db, keyringOf(ctx), input.id, ctx.actor),
});

// « C'est fait » déclare ce qu'Alex a fait : interdit aux agents, comme ajouter une séance.
export const completePlannedSessionAction = defineAction({
  name: "sport.session.complete",
  module: "sport",
  summary: "Marquer faite une séance prévue",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id, durationMinutes: z.number().int().min(1).max(600).nullish() }),
  run: async ({ db, actor }, input) => {
    await completePlannedSession(db, input.id, { durationMinutes: input.durationMinutes }, actor);
  },
});

export const createSkillAction = defineAction({
  name: "sport.skill.create",
  module: "sport",
  summary: "Ajouter une compétence à travailler (et ses étapes)",
  effect: "create",
  agents: "autonomous",
  input: skillInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createSkill(db, input, actor) }),
});

export const updateSkillAction = defineAction({
  name: "sport.skill.update",
  module: "sport",
  summary: "Modifier une compétence",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, skill: skillInputSchema }),
  run: ({ db, actor }, input) => updateSkill(db, input.id, input.skill, actor),
});

export const setSkillStepAction = defineAction({
  name: "sport.skill.step",
  module: "sport",
  summary: "Avancer ou reculer d'une étape dans une compétence",
  effect: "update",
  agents: "validation",
  input: z.object({ id, step: skillStepSchema }),
  run: ({ db, actor }, input) => setSkillStep(db, input.id, input.step, actor),
});

export const archiveSkillAction = defineAction({
  name: "sport.skill.archive",
  module: "sport",
  summary: "Retirer une compétence",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveSkill(db, input.id, actor),
});

export const saveEquipmentAction = defineAction({
  name: "sport.equipment.save",
  module: "sport",
  summary: "Ajouter ou modifier un matériel (vélo, chaussures…)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: id.nullable(), equipment: equipmentInputSchema }),
  run: async ({ db, actor }, input) => ({ id: await saveEquipment(db, input.id, input.equipment, actor) }),
});

export const linkEquipmentInventoryAction = defineAction({
  name: "sport.equipment.link",
  module: "sport",
  summary: "Relier un matériel à l'objet de l'inventaire qu'il est (sans le recopier)",
  effect: "update",
  agents: "validation",
  input: equipmentLinkSchema,
  run: ({ db, actor }, input) => linkEquipmentInventory(db, input, actor),
});

export const retireEquipmentAction = defineAction({
  name: "sport.equipment.retire",
  module: "sport",
  summary: "Mettre un matériel à la retraite",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => retireEquipment(db, input.id, actor),
});

export const addMaintenanceAction = defineAction({
  name: "sport.maintenance.add",
  module: "sport",
  summary: "Ajouter un entretien à suivre (tous les N km)",
  effect: "create",
  agents: "autonomous",
  input: maintenanceInputSchema,
  run: async ({ db, actor }, input) => ({ id: await addMaintenance(db, input, actor) }),
});

export const updateMaintenanceAction = defineAction({
  name: "sport.maintenance.update",
  module: "sport",
  summary: "Modifier un entretien (nom, intervalle)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, label: z.string(), intervalKm: z.number() }),
  run: ({ db, actor }, { id: maintenanceId, ...input }) => updateMaintenance(db, maintenanceId, input, actor),
});

export const archiveMaintenanceAction = defineAction({
  name: "sport.maintenance.archive",
  module: "sport",
  summary: "Ne plus suivre un entretien",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveMaintenance(db, input.id, actor),
});

export const createGoalAction = defineAction({
  name: "sport.goal.create",
  module: "sport",
  summary: "Se fixer un objectif sportif",
  effect: "create",
  agents: "validation",
  // `agenda: false` : une course sans rendez-vous (il se remet d'un geste depuis la fiche).
  input: z.intersection(goalInputSchema, z.object({ agenda: z.boolean().optional() })),
  run: async ({ db, actor }, input) => {
    const { agenda, ...goal } = input;
    const goalId = await createGoal(db, goal, actor);
    // Une course a son jour dans l'agenda dès sa création ; sans calendrier modifiable, l'objectif existe quand même.
    const event = goal.kind === "race" && agenda !== false ? await placeRaceInAgenda(db, goalId, actor) : null;
    return { id: goalId, inAgenda: event !== null };
  },
});

export const updateGoalAction = defineAction({
  name: "sport.goal.update",
  module: "sport",
  summary: "Modifier, abandonner ou reprendre un objectif sportif",
  effect: "update",
  agents: "validation",
  input: z
    .object({ id, status: z.enum(["active", "abandoned"]).optional(), ...goalPatchSchema.shape })
    .refine((v) => Object.keys(v).some((k) => k !== "id"), "rien à modifier"),
  run: async ({ db, actor }, input) => {
    const { id: goalId, status, ...patch } = input;
    if (Object.keys(patch).length) await updateGoal(db, goalId, patch, actor);
    if (status) await setGoalStatus(db, goalId, status, actor);
    // Jour ou nom changé : le rendez-vous du jour de la course suit.
    if (patch.raceOn !== undefined || patch.eventName !== undefined || patch.title !== undefined) await syncRaceEvent(db, goalId, actor);
    // Nouveau jour ou nouvelle distance : chercher tout de suite la séance qui en tient lieu.
    if (patch.raceOn !== undefined || patch.distanceKm !== undefined) await evaluateGoals(db, actor);
    // Option Hall of Fame cochée sur un résultat déjà acquis : inscrit maintenant, une seule fois.
    const hall = await inscribeSportGoal(db, goalId, actor);
    return { inscribed: hall?.created ?? false };
  },
});

export const confirmGoalAction = defineAction({
  name: "sport.goal.confirm",
  module: "sport",
  summary: "Confirmer le résultat d'une course (temps officiel)",
  effect: "update",
  // Le résultat officiel est le fait d'Alex : un agent ne l'écrit pas à sa place.
  agents: "forbidden",
  input: z.object({ id, ...confirmResultSchema.shape }),
  run: async ({ db, actor }, input) => {
    const { changed } = await confirmGoalResult(db, input.id, { seconds: input.seconds }, actor);
    const hall = await inscribeSportGoal(db, input.id, actor);
    return { changed, inscribed: hall?.created ?? false };
  },
});

export const goalStepAction = defineAction({
  name: "sport.goal.step",
  module: "sport",
  summary: "Cocher ou décocher une étape d'un objectif sportif",
  effect: "update",
  agents: "validation",
  input: z.object({ id, stepId: id, done: z.boolean() }),
  run: ({ db, actor }, input) => setGoalStep(db, input.id, input.stepId, input.done, actor),
});

export const removeGoalAction = defineAction({
  name: "sport.goal.remove",
  module: "sport",
  summary: "Retirer un objectif sportif",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: async ({ db, actor }, input) => {
    await removeRaceEvent(db, input.id, actor);
    await removeGoal(db, input.id, actor);
  },
});

export const goalAgendaAction = defineAction({
  name: "sport.goal.agenda",
  module: "sport",
  summary: "Mettre le jour d'une course dans l'agenda, l'en retirer, ou prendre le jour de l'agenda",
  effect: "update",
  agents: "validation",
  input: z.object({ id, mode: z.enum(["show", "hide", "follow"]) }),
  run: async ({ db, actor }, input) => {
    if (input.mode === "hide") {
      await removeRaceEvent(db, input.id, actor);
      return { inAgenda: false };
    }
    if (input.mode === "follow") {
      const event = await raceEventOf(db, input.id);
      if (!event) throw new AppError("NOT_FOUND", "cette course n'est plus dans l'agenda");
      await updateGoal(db, input.id, { raceOn: event.date }, actor);
      await evaluateGoals(db, actor);
      return { inAgenda: true };
    }
    const event = await placeRaceInAgenda(db, input.id, actor);
    if (!event) throw new AppError("INVALID_INPUT", "aucun calendrier modifiable : connecte Apple Calendar dans Réglages › Agenda");
    return { inAgenda: true };
  },
});

export const goalMailAction = defineAction({
  name: "sport.goal.mail",
  module: "sport",
  summary: "Relier un mail à un objectif sportif, ou l'en détacher",
  effect: "update",
  agents: "validation",
  input: z.union([z.object({ id, mailId: id }), z.object({ id, linkId: id })]),
  run: async ({ db, actor }, input) => {
    if ("mailId" in input) await linkGoalMail(db, input.id, input.mailId, actor);
    else await unlinkGoalMail(db, input.id, input.linkId, actor);
  },
});

export const importActivityFileAction = defineAction({
  name: "sport.activity.import_file",
  module: "sport",
  summary: "Importer une sortie depuis un fichier d'activité (.gpx, .tcx, .fit)",
  effect: "create",
  // Un fichier choisi par Alex sur son appareil : un agent n'en dépose pas à sa place.
  agents: "forbidden",
  input: activityFileInputSchema,
  run: (ctx, input) => importActivityFile(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const importArchiveBatchAction = defineAction({
  name: "sport.strava_archive.import",
  module: "sport",
  summary: "Importer un lot d'activités de l'archive Strava déposée dans la page",
  effect: "create",
  // L'archive d'Alex, ouverte sur son appareil : un agent n'en dépose pas à sa place.
  agents: "forbidden",
  input: archiveBatchInput,
  run: (ctx, input) => importArchiveBatch(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const applyWeekAction = defineAction({
  name: "sport.coach.apply",
  module: "sport",
  summary: "Inscrire dans l'agenda une semaine d'entraînement proposée et vérifiée",
  effect: "create",
  // Les mêmes droits que « Planifier une séance » (sport.session.plan), dont elle reprend le geste.
  agents: "validation",
  input: applyWeekSchema,
  run: ({ db, actor }, input) => applyWeek(db, input, actor),
});

export const updateSettingsAction = defineAction({
  name: "sport.settings.update",
  module: "sport",
  summary: "Changer les réglages du sport",
  effect: "update",
  agents: "validation",
  input: sportSettingsSchema,
  run: ({ db, actor, meta }, input) => updateSportSettings(db, input, actor, meta),
});

export const createWorkoutAction = defineAction({
  name: "sport.workout.create",
  module: "sport",
  summary: "Ajouter une séance faite à la main",
  effect: "create",
  agents: "forbidden",
  input: manualWorkoutSchema,
  run: async ({ db, actor }, input) => ({ id: await createManualWorkout(db, input, actor) }),
});

export const updateWorkoutAction = defineAction({
  name: "sport.workout.update",
  module: "sport",
  summary: "Corriger une séance (titre, type, notes…)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: workoutPatchSchema }),
  run: async ({ db, actor }, input) => {
    const workout = await updateWorkout(db, input.id, input.patch, actor);
    return { id: workout.id, title: workout.title };
  },
});

export const confirmWorkoutAction = defineAction({
  name: "sport.workout.confirm",
  module: "sport",
  summary: "Confirmer une séance détectée",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id, durationMinutes: z.number().int().min(1).max(600).nullish() }),
  run: async ({ db, actor }, { id: workoutId, ...input }) => {
    const workout = await confirmWorkout(db, workoutId, input, actor);
    return { id: workout.id, title: workout.title };
  },
});

export const dismissWorkoutAction = defineAction({
  name: "sport.workout.dismiss",
  module: "sport",
  summary: "Écarter une séance détectée",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id }),
  run: ({ db, actor }, input) => dismissWorkout(db, input.id, actor),
});

export const removeWorkoutAction = defineAction({
  name: "sport.workout.remove",
  module: "sport",
  summary: "Retirer une séance",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeWorkout(db, input.id, actor),
});

// ── Section Trek (17 décembre 2026) ───────────────────────────────────────
// Regrouper des jours de marche ou choisir ses compagnons : une IA peut le
// préparer (c'est du rangement), mais séparer un trek attend Alex.

export const groupTrekAction = defineAction({
  name: "sport.trek.group",
  module: "sport",
  summary: "Regrouper des jours de randonnée en un trek de plusieurs jours",
  effect: "update",
  agents: "autonomous",
  input: trekGroupSchema,
  run: ({ db, actor }, input) => groupTrek(db, input, actor),
});

export const splitTrekAction = defineAction({
  name: "sport.trek.split",
  module: "sport",
  summary: "Séparer un trek en jours de randonnée simples",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => splitTrek(db, input.id, actor),
});

export const trekCompanionsAction = defineAction({
  name: "sport.trek.companions",
  module: "sport",
  summary: "Choisir les compagnons d'une randonnée ou d'un trek (fiches de Contacts)",
  effect: "update",
  agents: "autonomous",
  input: companionsSchema.extend({ id }),
  run: ({ db, actor }, input) => setCompanions(db, input.id, input.people, actor),
});
