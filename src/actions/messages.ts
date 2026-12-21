import { z } from "zod";
import { dismissSlackWaiting, slackWaitingToTask } from "../domains/mail/slack";
import { bridgeInput, receiveMessages, receiveThreads } from "../domains/messages/bridge";
import { purgeThreadCopy, relayBatchInput, setThreadExcluded, setThreadPrivate, threadSettingInput } from "../domains/messages/threads";
import { linkInput, saveLinks } from "../domains/messages/links";
import { relayReportInput, reportRelay } from "../domains/messages/relay";
import { deleteShared, shareMessage, shareSchema } from "../domains/messages/shared";
import { AppError } from "../lib/errors";
import { defineAction, keyringOf } from "./action";

/**
 * Actions du module Messages (intégration du 19/12/2026) : Slack, la passerelle Beeper du Mac
 * (WhatsApp, Messenger, Instagram, LinkedIn) et les extraits partagés à la main. Un module à part
 * des Mails : il se coupe seul, et un agent doit l'avoir reçu pour y agir. Rien n'est jamais
 * envoyé à un tiers d'ici : SYLAS lit, relie et rappelle.
 */

/** Lot 20 : ce qui attend Alex dans Slack. L'ignorer ou en faire une tâche, une IA le fait seule (comme « traité »). */
const slackWaitingId = z.string().regex(/^(dm|mention):[A-Z0-9:.]+$/);

export const dismissSlackAction = defineAction({
  name: "slack.waiting.dismiss",
  module: "messages",
  summary: "Ignorer un message Slack qui attend une réponse (jusqu'au prochain message)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: slackWaitingId }),
  run: async ({ db, actor }, input) => {
    await dismissSlackWaiting(db, input.id, actor);
    return { dismissed: true };
  },
});

export const slackToTaskAction = defineAction({
  name: "slack.waiting.to_task",
  module: "messages",
  summary: "Faire une tâche « Répondre à … » d'un message Slack, avec son lien",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id: slackWaitingId }),
  run: ({ db, actor }, input) => slackWaitingToTask(db, input.id, actor),
});

export const slackLinksAction = defineAction({
  name: "slack.waiting.links",
  module: "messages",
  summary: "Relier un échange à un contact et à un contexte, choisir une échéance",
  effect: "update",
  agents: "forbidden",
  input: linkInput,
  run: ({ db, actor }, data) => saveLinks(db, data, actor),
});

export const receiveAction = defineAction({
  name: "messages.receive",
  module: "messages",
  summary: "Déposer les nouveaux messages du Mac",
  effect: "create",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: bridgeInput,
  run: (ctx, input) => receiveMessages(ctx.db, keyringOf(ctx), input, ctx.actor),
});
export const receiveThreadsAction = defineAction({
  name: "messages.receive_threads",
  module: "messages",
  summary: "Déposer un lot de conversations du Mac (contrat 2 : deux sens, groupes)",
  effect: "create",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: relayBatchInput,
  run: (ctx, input) => receiveThreads(ctx.db, keyringOf(ctx), input, ctx.actor),
});
/** MSG3 : exclure un fil, le passer en mode privé, effacer sa copie locale. Des choix d'Alex, jamais d'un agent. */
export const excludeThreadAction = defineAction({
  name: "messages.thread.exclude",
  module: "messages",
  summary: "Exclure une conversation de la relève, ou la réintégrer",
  effect: "update",
  agents: "forbidden",
  input: threadSettingInput,
  run: ({ db, actor }, input) => setThreadExcluded(db, input, actor),
});
export const privateThreadAction = defineAction({
  name: "messages.thread.private",
  module: "messages",
  summary: "Passer une conversation en mode privé, ou en sortir",
  effect: "update",
  agents: "forbidden",
  input: threadSettingInput,
  run: ({ db, actor }, input) => setThreadPrivate(db, input, actor),
});
export const purgeThreadAction = defineAction({
  name: "messages.thread.purge",
  module: "messages",
  summary: "Effacer la copie locale d'une conversation exclue (rien n'est supprimé à la source)",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, { id }) => purgeThreadCopy(db, id, actor),
});
export const shareAction = defineAction({
  name: "messages.share",
  module: "messages",
  summary: "Garder un extrait partagé",
  effect: "create",
  agents: "forbidden",
  input: shareSchema,
  run: (ctx, input) => shareMessage(ctx.db, keyringOf(ctx), input, ctx.actor),
});
export const deleteSharedAction = defineAction({
  name: "messages.remove",
  module: "messages",
  summary: "Supprimer un extrait partagé",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, { id }) => deleteShared(db, id, actor),
});

export const relayReportAction = defineAction({
  name: "messages.relay.report",
  module: "messages",
  summary: "Noter le bilan d'un passage de la relève du Mac (états par compte, sans contenu)",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: relayReportInput,
  run: ({ db, actor, principal }, input) => {
    // Le bilan appartient au jeton qui l'envoie : seul l'agent du Mac en a un.
    if (principal.kind !== "token") throw new AppError("FORBIDDEN", "Bilan réservé à la relève du Mac.");
    return reportRelay(db, principal.tokenId, input, actor);
  },
});
