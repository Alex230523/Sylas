import { z } from "zod";
import { dismissSlackWaiting, slackWaitingToTask } from "../domains/mail/slack";
import { bridgeInput, receiveMessages, receiveThreads } from "../domains/messages/bridge";
import { purgeThreadCopy, relayBatchInput, setThreadExcluded, setThreadPrivate, threadSettingInput } from "../domains/messages/threads";
import {
  mediaRequestInput,
  mediaResultsInput,
  pendingMedia,
  recordMediaFailures,
  requestMedia,
  storeMedia,
} from "../domains/messages/medias";
import { retryTranscript, transcriptRetryInput } from "../domains/messages/transcripts";
import { fileMedia, filingInput } from "../domains/messages/media-filing";
import { linkInput, saveLinks } from "../domains/messages/links";
import { logoRemoveInput, logoSetInput, removePlatformLogo, setPlatformLogo } from "../domains/messages/logos";
import { associateInput, associateThread } from "../domains/messages/project-suggest";
import { setThreadProjects, threadProjectsInput } from "../domains/messages/projects";
import { saveEntry, saveEntryInput } from "../domains/messages/saved";
import { catchupInput, relayReportInput, reportRelay, requestCatchup } from "../domains/messages/relay";
import { deleteShared, shareMessage, shareSchema } from "../domains/messages/shared";
import {
  pendingReadMarks,
  readMarkResultsInput,
  recordReadMarkResults,
  markThreadHandled,
  setThreadCategories,
  setThreadFlag,
  setThreadRead,
  threadCategoriesInput,
  threadFlagInput,
  threadHandledInput,
  threadReadInput,
} from "../domains/messages/reading";
import { markRecapRead, markRecapSeen, recapReadInput, recapSeenInput } from "../domains/messages/recap";
import { attachInput, attachOutFile, detachInput, detachOutFile } from "../domains/messages/outgoing-files";
import {
  claimPendingSends,
  deleteMessageDraft,
  draftKeyInput,
  draftSaveInput,
  queueMessageSend,
  recordSendResults,
  retryMessageSend,
  saveMessageDraft,
  sendIdInput,
  sendInput,
  sendResultsInput,
  sendSettleInput,
  settleMessageSend,
  verifyMessageSend,
  withdrawMessageSend,
} from "../domains/messages/compose";
import {
  addQuietPeriod,
  alertRuleInput,
  alertSettingsInput,
  gesturesInput,
  quietPeriodInput,
  removeQuietPeriod,
  saveAlertSettings,
  saveGestures,
  setAlertRule,
} from "../domains/messages/alerts";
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

// Demander à la relève du Mac de relire les dernières heures : un geste d'Alex sur son propre Mac, jamais d'un agent.
export const relayCatchupAction = defineAction({
  name: "messages.relay.catchup",
  module: "messages",
  summary: "Demander à la relève du Mac de relire les messages des dernières heures",
  effect: "update",
  agents: "forbidden",
  input: catchupInput,
  run: ({ db, actor }, input) => requestCatchup(db, input, actor),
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

// MSG5 et MSG8 : lecture, favori, épinglage et catégories d'une conversation. Des gestes et une lecture d'Alex :
// aucune IA ne les fait (un fil marqué lu par un agent serait un fil qu'Alex n'a pas vu).
export const threadReadAction = defineAction({
  name: "messages.thread.read",
  module: "messages",
  summary: "Marquer une conversation lue (jusqu'à un message) ou non lue",
  effect: "update",
  agents: "forbidden",
  input: threadReadInput,
  run: ({ db, actor }, input) => setThreadRead(db, input, actor),
});

export const threadFlagAction = defineAction({
  name: "messages.thread.flag",
  module: "messages",
  summary: "Mettre ou retirer une conversation des favoris, des épinglées ou des archives, ou la traduire (dans SYLAS seulement)",
  effect: "update",
  agents: "forbidden",
  input: threadFlagInput,
  run: ({ db, actor }, input) => setThreadFlag(db, input, actor),
});

export const threadHandledAction = defineAction({
  name: "messages.thread.handled",
  module: "messages",
  summary: "Dire qu'une conversation n'attend plus de réponse : elle quitte « À traiter » jusqu'au prochain message reçu",
  effect: "update",
  // Comme « Ignorer » de Slack et « Traité » des mails : rien ne part, rien n'est marqué lu.
  agents: "autonomous",
  input: threadHandledInput,
  run: ({ db, actor }, input) => markThreadHandled(db, input, actor),
});

export const threadCategoriesAction = defineAction({
  name: "messages.thread.categories",
  module: "messages",
  summary: "Classer une conversation entière dans les catégories communes aux Mails",
  effect: "update",
  agents: "forbidden",
  input: threadCategoriesInput,
  run: ({ db, actor }, input) => setThreadCategories(db, input, actor),
});

export const threadProjectsAction = defineAction({
  name: "messages.thread.projects",
  module: "messages",
  summary: "Choisir les projets secondaires d'une conversation entière",
  effect: "update",
  agents: "forbidden",
  input: threadProjectsInput,
  run: ({ db, actor }, input) => setThreadProjects(db, input, actor),
});

export const associateThreadAction = defineAction({
  name: "messages.thread.associate",
  module: "messages",
  summary: "Associer une conversation au projet proposé, ou écarter la proposition",
  effect: "update",
  agents: "forbidden",
  input: associateInput,
  run: ({ db, actor }, input) => associateThread(db, input, actor),
});

export const saveEntryAction = defineAction({
  name: "messages.entry.save",
  module: "messages",
  summary: "Enregistrer un message pour le retrouver, ou le retirer des messages enregistrés",
  effect: "update",
  agents: "forbidden",
  input: saveEntryInput,
  run: ({ db, actor }, input) => saveEntry(db, input, actor),
});

/** La relève du Mac lit les lectures à reporter dans Beeper, puis dit ce qu'elle a fait (jeton « Messages »). */
export const readMarksListAction = defineAction({
  name: "messages.read_marks.list",
  module: "messages",
  summary: "Lister les conversations à marquer lues dans Beeper (relève du Mac)",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: z.strictObject({ limit: z.number().int().min(1).max(200).default(50) }),
  run: async (ctx, input) => ({ marks: await pendingReadMarks(ctx.db, keyringOf(ctx), input.limit) }),
});

export const readMarksReportAction = defineAction({
  name: "messages.read_marks.report",
  module: "messages",
  summary: "Enregistrer ce que la relève du Mac a marqué lu dans Beeper",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: readMarkResultsInput,
  run: ({ db, actor }, input) => recordReadMarkResults(db, input, actor),
});

// MSG9, étape 12A : une pièce demandée par Alex, apportée par la relève du Mac. Aucune IA ne fait venir un fichier.
export const mediaRequestAction = defineAction({
  name: "messages.media.request",
  module: "messages",
  summary: "Demander une photo, un vocal ou un fichier d'une conversation à la relève du Mac",
  effect: "update",
  agents: "forbidden",
  input: mediaRequestInput,
  run: (ctx, input) => requestMedia(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const transcriptRetryAction = defineAction({
  name: "messages.transcript.retry",
  module: "messages",
  summary: "Réessayer la transcription locale d'un vocal déjà apporté",
  effect: "update",
  agents: "forbidden",
  input: transcriptRetryInput,
  run: (ctx, input) => retryTranscript(ctx.db, input, ctx.actor),
});

export const mediaFileAction = defineAction({
  name: "messages.media.file",
  module: "messages",
  summary: "Ranger dans Documents une pièce apportée d'une conversation",
  effect: "create",
  agents: "forbidden",
  input: filingInput,
  run: (ctx, input) => fileMedia(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const mediaListAction = defineAction({
  name: "messages.media.list",
  module: "messages",
  summary: "Lister les pièces à aller chercher dans Beeper (relève du Mac)",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: z.strictObject({}),
  run: async (ctx) => ({ files: await pendingMedia(ctx.db, keyringOf(ctx)) }),
});

export const mediaStoreAction = defineAction({
  name: "messages.media.store",
  module: "messages",
  summary: "Déposer une pièce demandée (relève du Mac)",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: z.strictObject({ id: z.uuid(), bytes: z.instanceof(Buffer) }),
  run: (ctx, input) => storeMedia(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const mediaFailuresAction = defineAction({
  name: "messages.media.report",
  module: "messages",
  summary: "Dire pourquoi une pièce demandée n'a pas pu venir (relève du Mac)",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: mediaResultsInput,
  run: ({ db, actor }, input) => recordMediaFailures(db, input, actor),
});

// MSG6 : le résumé consulté (le repère avance) et « Marquer les messages résumés comme lus ». La consultation et la
// lecture sont celles d'Alex : aucune IA ne les fait à sa place.
export const recapSeenAction = defineAction({
  name: "messages.recap.seen",
  module: "messages",
  summary: "Noter que le résumé des derniers messages a été consulté (le repère avance)",
  effect: "update",
  agents: "forbidden",
  input: recapSeenInput,
  run: ({ db, actor }, input) => markRecapSeen(db, input, actor),
});

export const recapReadAction = defineAction({
  name: "messages.recap.read",
  module: "messages",
  summary: "Marquer lus les messages du résumé affiché, et seulement eux",
  effect: "update",
  agents: "forbidden",
  input: recapReadInput,
  run: ({ db, actor }, input) => markRecapRead(db, input, actor),
});

// MSG9 : brouillon et réponse. Un agent peut préparer un brouillon avec l'accord d'Alex, jamais envoyer : SYLAS ne
// répond jamais automatiquement. La relève du Mac prend les envois et dit ce qui est parti (jeton « Messages »).
export const draftSaveAction = defineAction({
  name: "messages.draft.save",
  module: "messages",
  summary: "Enregistrer le brouillon d'une réponse dans une conversation",
  effect: "update",
  agents: "validation",
  input: draftSaveInput,
  run: (ctx, input) => saveMessageDraft(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const draftDeleteAction = defineAction({
  name: "messages.draft.delete",
  module: "messages",
  summary: "Supprimer le brouillon d'une réponse",
  effect: "delete",
  agents: "validation",
  input: draftKeyInput,
  run: ({ db, actor }, input) => deleteMessageDraft(db, input, actor),
});

export const draftAttachAction = defineAction({
  name: "messages.draft.attach",
  module: "messages",
  summary: "Joindre une photo ou un fichier au brouillon d'une réponse",
  effect: "create",
  agents: "forbidden",
  input: attachInput,
  run: (ctx, input) => attachOutFile(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const draftDetachAction = defineAction({
  name: "messages.draft.detach",
  module: "messages",
  summary: "Retirer le fichier joint au brouillon d'une réponse",
  effect: "delete",
  agents: "forbidden",
  input: detachInput,
  run: ({ db, actor }, input) => detachOutFile(db, input, actor),
});

export const sendAction = defineAction({
  name: "messages.send",
  module: "messages",
  summary: "Envoyer une réponse depuis SYLAS (comptes où l'envoi est testé)",
  effect: "create",
  agents: "forbidden",
  input: sendInput,
  run: (ctx, input) => queueMessageSend(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const sendVerifyAction = defineAction({
  name: "messages.send.verify",
  module: "messages",
  summary: "Chercher dans l'historique un envoi à l'issue incertaine",
  effect: "update",
  agents: "autonomous",
  input: sendIdInput,
  run: (ctx, input) => verifyMessageSend(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const sendSettleAction = defineAction({
  name: "messages.send.settle",
  module: "messages",
  summary: "Dire soi-même si un fichier à l'envoi incertain est bien parti",
  effect: "update",
  agents: "forbidden",
  input: sendSettleInput,
  run: (ctx, input) => settleMessageSend(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const sendRetryAction = defineAction({
  name: "messages.send.retry",
  module: "messages",
  summary: "Réessayer un envoi qui a échoué",
  effect: "update",
  agents: "forbidden",
  input: sendIdInput,
  run: (ctx, input) => retryMessageSend(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const sendWithdrawAction = defineAction({
  name: "messages.send.withdraw",
  module: "messages",
  summary: "Annuler un envoi pas encore parti et remettre le texte dans le brouillon",
  effect: "update",
  agents: "validation",
  input: sendIdInput,
  run: (ctx, input) => withdrawMessageSend(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const sendsClaimAction = defineAction({
  name: "messages.sends.claim",
  module: "messages",
  summary: "Prendre les réponses à envoyer (relève du Mac)",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: z.strictObject({ limit: z.number().int().min(1).max(100).default(20) }),
  run: async (ctx, input) => ({ sends: await claimPendingSends(ctx.db, keyringOf(ctx), input.limit) }),
});

export const sendsReportAction = defineAction({
  name: "messages.sends.report",
  module: "messages",
  summary: "Enregistrer ce que la relève du Mac a envoyé",
  effect: "update",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: sendResultsInput,
  run: (ctx, input) => recordSendResults(ctx.db, keyringOf(ctx), input, ctx.actor),
});

// ── Alertes et gestes (Communication V7, étape 09E) : à Alex seul, une IA ne se rend pas bruyante ni muette. ──

export const alertSettingsAction = defineAction({
  name: "messages.alerts.settings",
  module: "messages",
  summary: "Régler les alertes de messages et ce qu'elles montrent",
  effect: "update",
  agents: "forbidden",
  input: alertSettingsInput,
  run: ({ db, actor }, input) => saveAlertSettings(db, input, actor),
});

export const alertRuleAction = defineAction({
  name: "messages.alerts.rule",
  module: "messages",
  summary: "Régler l'alerte d'une conversation, d'un contact, d'un projet ou d'une plateforme",
  effect: "update",
  agents: "forbidden",
  input: alertRuleInput,
  run: ({ db, actor }, input) => setAlertRule(db, input, actor),
});

export const quietAddAction = defineAction({
  name: "messages.quiet.add",
  module: "messages",
  summary: "Ajouter une période de tranquillité",
  effect: "create",
  agents: "forbidden",
  input: quietPeriodInput,
  run: ({ db, actor }, input) => addQuietPeriod(db, input, actor),
});

export const quietRemoveAction = defineAction({
  name: "messages.quiet.remove",
  module: "messages",
  summary: "Retirer une période de tranquillité",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeQuietPeriod(db, input.id, actor),
});

export const gesturesAction = defineAction({
  name: "messages.gestures",
  module: "messages",
  summary: "Régler les gestes de Messages",
  effect: "update",
  agents: "forbidden",
  input: gesturesInput,
  run: ({ db, actor }, input) => saveGestures(db, input, actor),
});

// Pas d'écran de réglage (demande d'Alex) : le logo se dépose par cette action, une fois par plateforme.
export const logoSetAction = defineAction({
  name: "messages.logo.set",
  module: "messages",
  summary: "Déposer le logo d'une plateforme de messagerie (pastille des conversations)",
  effect: "update",
  agents: "autonomous",
  input: logoSetInput,
  run: ({ db, actor }, input) => setPlatformLogo(db, input, actor),
});
export const logoRemoveAction = defineAction({
  name: "messages.logo.remove",
  module: "messages",
  summary: "Retirer le logo d'une plateforme : la pastille reprend ses deux lettres",
  effect: "delete",
  agents: "validation",
  input: logoRemoveInput,
  run: ({ db, actor }, input) => removePlatformLogo(db, input, actor),
});
