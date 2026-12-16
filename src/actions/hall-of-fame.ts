import { z } from "zod";
import { addBucketItem, removeBucketItem, renameBucketItem, setBucketDone } from "../domains/halloffame/bucket";
import { createLifeGoal, lifeGoalInputSchema, lifeGoalPatchSchema, removeLifeGoal, updateLifeGoal } from "../domains/halloffame/goals";
import { saveFrameText, saveYearRecap, yearStats } from "../domains/halloffame/recap";
import { createTicket, removeTicket, ticketInputSchema, ticketPatchSchema, updateTicket } from "../domains/halloffame/tickets";
import { createTrophy, removeTrophy, trophyInputSchema } from "../domains/halloffame/trophies";
import { localDate } from "../lib/time";
import { defineAction } from "./action";

/**
 * Actions du Hall of Fame (lot 15). Ranger un billet ou une idée dans la
 * bucket list, une IA le fait seule ; ce qui dit ce qu'Alex a accompli ou
 * veut accomplir (trophée, objectif de vie, ligne cochée, texte du cadre de
 * l'année) demande sa validation, comme tout retrait (ADR 0050).
 */

const id = z.uuid();
const year = z.number().int().min(2000).max(2100);

export const createTicketAction = defineAction({
  name: "hof.ticket.create",
  module: "hall-of-fame",
  summary: "Ajouter un billet (concert, match, spectacle…)",
  effect: "create",
  agents: "autonomous",
  input: ticketInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createTicket(db, input, actor) }),
});

export const updateTicketAction = defineAction({
  name: "hof.ticket.update",
  module: "hall-of-fame",
  summary: "Modifier un billet",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: ticketPatchSchema }),
  run: ({ db, actor }, input) => updateTicket(db, input.id, input.patch, actor),
});

export const removeTicketAction = defineAction({
  name: "hof.ticket.remove",
  module: "hall-of-fame",
  summary: "Retirer un billet",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeTicket(db, input.id, actor),
});

export const addBucketItemAction = defineAction({
  name: "hof.bucket.add",
  module: "hall-of-fame",
  summary: "Ajouter une ligne à la bucket list",
  effect: "create",
  agents: "autonomous",
  input: z.object({ title: z.string().max(300) }),
  run: async ({ db, actor }, input) => ({ id: await addBucketItem(db, input.title, actor) }),
});

export const updateBucketItemAction = defineAction({
  name: "hof.bucket.update",
  module: "hall-of-fame",
  summary: "Cocher, décocher ou renommer une ligne de la bucket list",
  effect: "update",
  agents: "validation",
  input: z
    .object({ id, done: z.boolean().optional(), title: z.string().max(300).optional() })
    .refine((v) => v.done !== undefined || v.title !== undefined, "rien à modifier"),
  run: async ({ db, actor }, input) => {
    if (input.title !== undefined) await renameBucketItem(db, input.id, input.title, actor);
    if (input.done !== undefined) await setBucketDone(db, input.id, input.done, actor);
  },
});

export const removeBucketItemAction = defineAction({
  name: "hof.bucket.remove",
  module: "hall-of-fame",
  summary: "Retirer une ligne de la bucket list",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeBucketItem(db, input.id, actor),
});

export const createLifeGoalAction = defineAction({
  name: "hof.goal.create",
  module: "hall-of-fame",
  summary: "Ajouter un objectif de l'année",
  effect: "create",
  agents: "validation",
  input: lifeGoalInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createLifeGoal(db, input, actor) }),
});

export const updateLifeGoalAction = defineAction({
  name: "hof.goal.update",
  module: "hall-of-fame",
  summary: "Modifier un objectif de l'année",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: lifeGoalPatchSchema }),
  run: ({ db, actor }, input) => updateLifeGoal(db, input.id, input.patch, actor),
});

export const removeLifeGoalAction = defineAction({
  name: "hof.goal.remove",
  module: "hall-of-fame",
  summary: "Retirer un objectif de l'année",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeLifeGoal(db, input.id, actor),
});

export const createTrophyAction = defineAction({
  name: "hof.trophy.create",
  module: "hall-of-fame",
  summary: "Ajouter un trophée",
  effect: "create",
  agents: "validation",
  input: trophyInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createTrophy(db, input, actor) }),
});

export const removeTrophyAction = defineAction({
  name: "hof.trophy.remove",
  module: "hall-of-fame",
  summary: "Retirer un trophée",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeTrophy(db, input.id, actor),
});

export const recomputeRecapAction = defineAction({
  name: "hof.recap.recompute",
  module: "hall-of-fame",
  summary: "Recalculer les chiffres d'une année (le texte du cadre est gardé)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ year }),
  run: async ({ db, actor }, input) => ({
    recap: await saveYearRecap(db, input.year, await yearStats(db, input.year, localDate()), null, actor),
  }),
});

export const saveFrameTextAction = defineAction({
  name: "hof.recap.frame_text",
  module: "hall-of-fame",
  summary: "Réécrire le texte du cadre d'une année (vide : celui de SYLAS)",
  effect: "update",
  agents: "validation",
  input: z.object({ year, frameText: z.string().max(400).nullable() }),
  run: ({ db, actor }, input) => saveFrameText(db, input.year, input.frameText, actor),
});
