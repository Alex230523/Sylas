import { z } from "zod";
import { careerInputSchema, careerPatchSchema, createCareerGoal, removeCareerGoal, updateCareerGoal } from "../domains/objectives/career";
import {
  createFinanceGoal,
  financeInputSchema,
  financePatchSchema,
  removeFinanceGoal,
  updateFinanceGoal,
} from "../domains/objectives/finance";
import {
  addLearningStep,
  addLearningTask,
  addLearningTime,
  createLearning,
  learningInputSchema,
  learningPatchSchema,
  learningStepInputSchema,
  learningStepPatchSchema,
  learningTaskInputSchema,
  learningTimeInputSchema,
  removeLearning,
  removeLearningStep,
  removeLearningTime,
  updateLearning,
  updateLearningStep,
} from "../domains/objectives/learning";
import { addNextAction, nextActionInputSchema, reviewInputSchema, saveReview } from "../domains/objectives/pilotage";
import { defineAction } from "./action";

/**
 * Actions d'Objectifs : Apprendre (ADR 0075), Carrière (ADR 0076), Finance (ADR 0077) et Pilotage (ADR 0078). Ce qu'Alex veut apprendre, son
 * plan et le temps qu'il y passe disent ce qu'il vise et ce qu'il a fait :
 * une IA ne l'écrit que sur validation, comme les objectifs de l'année.
 */
const id = z.uuid();

export const createLearningAction = defineAction({
  name: "objectives.learning.create",
  module: "hall-of-fame",
  summary: "Ajouter une compétence ou un domaine à apprendre",
  effect: "create",
  agents: "validation",
  input: learningInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createLearning(db, input, actor) }),
});

export const updateLearningAction = defineAction({
  name: "objectives.learning.update",
  module: "hall-of-fame",
  summary: "Modifier un apprentissage (état, durée visée, échéance)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: learningPatchSchema }),
  run: ({ db, actor }, input) => updateLearning(db, input.id, input.patch, actor),
});

export const removeLearningAction = defineAction({
  name: "objectives.learning.remove",
  module: "hall-of-fame",
  summary: "Retirer un apprentissage",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeLearning(db, input.id, actor),
});

export const addLearningStepAction = defineAction({
  name: "objectives.learning_step.add",
  module: "hall-of-fame",
  summary: "Ajouter une étape au plan d'un apprentissage",
  effect: "create",
  agents: "validation",
  input: learningStepInputSchema.extend({ goalId: id }),
  run: async ({ db, actor }, { goalId, ...input }) => ({ id: await addLearningStep(db, goalId, input, actor) }),
});

export const updateLearningStepAction = defineAction({
  name: "objectives.learning_step.update",
  module: "hall-of-fame",
  summary: "Cocher ou modifier une étape d'un apprentissage",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: learningStepPatchSchema }),
  run: ({ db, actor }, input) => updateLearningStep(db, input.id, input.patch, actor),
});

export const removeLearningStepAction = defineAction({
  name: "objectives.learning_step.remove",
  module: "hall-of-fame",
  summary: "Retirer une étape d'un apprentissage",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeLearningStep(db, input.id, actor),
});

export const addLearningTimeAction = defineAction({
  name: "objectives.learning_time.add",
  module: "hall-of-fame",
  summary: "Noter du temps passé sur un apprentissage",
  effect: "create",
  agents: "validation",
  input: learningTimeInputSchema.extend({ goalId: id }),
  run: async ({ db, actor }, { goalId, ...input }) => ({ id: await addLearningTime(db, goalId, input, actor) }),
});

export const removeLearningTimeAction = defineAction({
  name: "objectives.learning_time.remove",
  module: "hall-of-fame",
  summary: "Retirer un temps noté sur un apprentissage",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeLearningTime(db, input.id, actor),
});

export const addLearningTaskAction = defineAction({
  name: "objectives.learning_task.add",
  module: "hall-of-fame",
  summary: "Créer une tâche reliée à un apprentissage",
  effect: "create",
  agents: "validation",
  input: learningTaskInputSchema.extend({ goalId: id }),
  run: async ({ db, actor }, { goalId, ...input }) => ({ id: await addLearningTask(db, goalId, input, actor) }),
});

/**
 * Objectifs de carrière (ADR 0076) : ce qu'Alex vise dans un projet ou dans
 * son emploi. Sur validation pour une IA.
 */
export const createCareerGoalAction = defineAction({
  name: "objectives.career.create",
  module: "hall-of-fame",
  summary: "Ajouter un objectif de carrière (dans un projet ou dans l'emploi)",
  effect: "create",
  agents: "validation",
  input: careerInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createCareerGoal(db, input, actor) }),
});

export const updateCareerGoalAction = defineAction({
  name: "objectives.career.update",
  module: "hall-of-fame",
  summary: "Modifier un objectif de carrière (avancement, état, échéance)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: careerPatchSchema }),
  run: ({ db, actor }, input) => updateCareerGoal(db, input.id, input.patch, actor),
});

export const removeCareerGoalAction = defineAction({
  name: "objectives.career.remove",
  module: "hall-of-fame",
  summary: "Retirer un objectif de carrière",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeCareerGoal(db, input.id, actor),
});

/**
 * Objectifs de finance (ADR 0077) : épargne, apport, patrimoine, budget. Sur
 * validation pour une IA.
 */
export const createFinanceGoalAction = defineAction({
  name: "objectives.finance.create",
  module: "hall-of-fame",
  summary: "Ajouter un objectif de finance (épargne, apport, patrimoine, budget)",
  effect: "create",
  agents: "validation",
  input: financeInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createFinanceGoal(db, input, actor) }),
});

export const updateFinanceGoalAction = defineAction({
  name: "objectives.finance.update",
  module: "hall-of-fame",
  summary: "Modifier un objectif de finance (montant, état, échéance, comptes)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: financePatchSchema }),
  run: ({ db, actor }, input) => updateFinanceGoal(db, input.id, input.patch, actor),
});

export const removeFinanceGoalAction = defineAction({
  name: "objectives.finance.remove",
  module: "hall-of-fame",
  summary: "Retirer un objectif de finance",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeFinanceGoal(db, input.id, actor),
});

/**
 * Pilotage (ADR 0078) : la prochaine action d'un objectif (une tâche reliée)
 * et le bilan du mois. Sur validation pour une IA : c'est à Alex de dire ce
 * qu'il fait ensuite et ce qu'il retient.
 */
export const addNextActionAction = defineAction({
  name: "objectives.next_action.add",
  module: "hall-of-fame",
  summary: "Poser la prochaine action d'un objectif (une tâche reliée)",
  effect: "create",
  agents: "validation",
  input: nextActionInputSchema,
  run: async ({ db, actor }, input) => ({ id: await addNextAction(db, input, actor) }),
});

export const saveReviewAction = defineAction({
  name: "objectives.review.save",
  module: "hall-of-fame",
  summary: "Noter le bilan du mois des objectifs",
  effect: "update",
  agents: "validation",
  input: reviewInputSchema,
  run: async ({ db, actor }, input) => ({ month: (await saveReview(db, input, actor)).month }),
});
