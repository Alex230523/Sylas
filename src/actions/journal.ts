import { z } from "zod";
import { captureDay, entryInputSchema, saveEntry } from "../domains/journal/entries";
import {
  archiveHabit,
  checkHabit,
  createHabit,
  habitCheckSchema,
  habitInputSchema,
  habitMeasureInputSchema,
  moveHabit,
  setHabitMeasure,
  updateHabit,
} from "../domains/journal/habits";
import { isLocalDate } from "../lib/time";
import { defineAction, keyringOf } from "./action";

/**
 * Actions du journal (lot 15). Le journal est le texte intime d'Alex : une
 * IA n'y écrit jamais, et ne coche pas une habitude à sa place — ce serait
 * déclarer en son nom ce qu'il a fait (ADR 0050, « interdit »). Elle peut
 * faire reprendre la photographie d'une journée, que SYLAS fait déjà seul
 * chaque soir ; organiser les habitudes demande la validation d'Alex.
 */

const day = z.string().refine(isLocalDate, "jour invalide");
const id = z.uuid();

export const saveEntryAction = defineAction({
  name: "journal.entry.save",
  module: "journal",
  summary: "Écrire l'entrée d'un jour (texte chiffré, humeur)",
  effect: "update",
  agents: "forbidden",
  input: z.object({ day, entry: entryInputSchema }),
  run: (ctx, input) => saveEntry(ctx.db, keyringOf(ctx), input.day, input.entry, ctx.actor),
});

export const captureDayAction = defineAction({
  name: "journal.day.capture",
  module: "journal",
  summary: "Photographier à nouveau une journée (« Mettre à jour la journée »)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ day }),
  run: async (ctx, input) => ({ id: await captureDay(ctx.db, keyringOf(ctx), input.day, ctx.actor) }),
});

export const checkHabitAction = defineAction({
  name: "journal.habit.check",
  module: "journal",
  summary: "Cocher ou décocher une habitude",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id, check: habitCheckSchema }),
  run: ({ db, actor }, input) => checkHabit(db, input.id, input.check, actor),
});

/** Plan unique 23 : noter la mesure d'un jour (pages, minutes, heure du dernier écran). Comme une coche : à Alex seul. */
export const measureHabitAction = defineAction({
  name: "journal.habit.measure",
  module: "journal",
  summary: "Noter la mesure d'une habitude pour un jour (pages, minutes, heure du dernier écran)",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id, measure: habitMeasureInputSchema }),
  run: ({ db, actor }, input) => setHabitMeasure(db, input.id, input.measure, actor),
});

export const createHabitAction = defineAction({
  name: "journal.habit.create",
  module: "journal",
  summary: "Ajouter une habitude",
  effect: "create",
  agents: "validation",
  input: habitInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createHabit(db, input, actor) }),
});

export const updateHabitAction = defineAction({
  name: "journal.habit.update",
  module: "journal",
  summary: "Modifier une habitude",
  effect: "update",
  agents: "validation",
  input: z.object({ id, habit: habitInputSchema }),
  run: ({ db, actor }, input) => updateHabit(db, input.id, input.habit, actor),
});

export const moveHabitAction = defineAction({
  name: "journal.habit.move",
  module: "journal",
  summary: "Changer l'ordre des habitudes",
  effect: "update",
  agents: "validation",
  input: z.object({ id, direction: z.enum(["up", "down"]) }),
  run: ({ db, actor }, input) => moveHabit(db, input.id, input.direction, actor),
});

export const archiveHabitAction = defineAction({
  name: "journal.habit.archive",
  module: "journal",
  summary: "Retirer une habitude (son historique reste)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveHabit(db, input.id, actor),
});
