import { applyTransform, transformInput } from "../domains/transform/transform";
import { defineAction, keyringOf } from "./action";

/**
 * « Transformer en… » (Communication V7, étape 10B). La source est un contenu écrit par quelqu'un d'autre : une IA ne
 * crée rien à partir d'elle, la confirmation est toujours un clic d'Alex.
 */
export const transformAction = defineAction({
  name: "communication.transform",
  module: "mails",
  summary: "Créer un élément (tâche, événement, note…) depuis un mail ou un message, avec son lien retour",
  effect: "create",
  agents: "forbidden",
  input: transformInput,
  run: (ctx, input) => applyTransform(ctx.db, keyringOf(ctx), input, ctx.actor),
});
