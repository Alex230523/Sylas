import { linkInput, saveLinks } from "../domains/messages/links";
import { bridgeInput, receiveMessages } from "../domains/messages/bridge";
import { z } from "zod";
import { discardDraft, draftInputSchema, queueReply, saveDraft } from "../domains/mail/drafts";
import { setMailHandled } from "../domains/mail/inbox";
import { queueArchive, retryReply } from "../domains/mail/outbox";
import { markBillPaid } from "../domains/mail/bills";
import { createTaskFromMail } from "../domains/mail/mail-tasks";
import { parcelStatusSchema, setParcelStatus } from "../domains/mail/parcels";
import { removeSenderContext, senderContextSchema, senderSchema, setSenderContext } from "../domains/mail/senders";
import { dismissSlackWaiting, slackWaitingToTask } from "../domains/mail/slack";
import { correctTriage, requeueTriage, triageCorrectionSchema } from "../domains/mail/triage";
import { shareSchema, shareMessage, deleteShared } from "../domains/messages/shared";
import { defineAction, keyringOf } from "./action";

/**
 * Actions des mails (lot 15). ADR 0050 :
 * - une IA peut ranger, marquer traité, préparer une réponse et relancer le
 *   tri seule ;
 * - envoyer une réponse ou jeter le brouillon d'Alex demande sa validation ;
 * - corriger le tri lui est interdit : c'est la vérité d'Alex, gardée pour
 *   évaluer le tri lui-même.
 * Une IA qui lit un mail ne reçoit de toute façon aucun outil d'action
 * (injection de prompt, AGENTS.md).
 */

const mailId = z.uuid();

export const setHandledAction = defineAction({
  name: "mail.handled.set",
  module: "mails",
  summary: "Marquer un mail traité dans SYLAS, ou le remettre à traiter",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: mailId, handled: z.boolean() }),
  run: ({ db, actor }, input) => setMailHandled(db, input.id, input.handled, actor),
});

export const archiveMailAction = defineAction({
  name: "mail.archive",
  module: "mails",
  summary: "Ranger un mail dans les archives du fournisseur (Gmail, Outlook)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: mailId }),
  run: async ({ db, actor, meta }, input) => ({ queued: await queueArchive(db, input.id, { automatic: false, actor, meta }) }),
});

export const saveDraftAction = defineAction({
  name: "mail.draft.save",
  module: "mails",
  summary: "Enregistrer le brouillon de réponse à un mail (rien n'est envoyé)",
  effect: "update",
  agents: "autonomous",
  input: draftInputSchema.extend({ id: mailId }),
  run: ({ db, actor }, { id, ...draft }) => saveDraft(db, id, draft, actor),
});

export const discardDraftAction = defineAction({
  name: "mail.draft.discard",
  module: "mails",
  summary: "Supprimer le brouillon de réponse",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: mailId }),
  run: ({ db, actor }, input) => discardDraft(db, input.id, actor),
});

export const sendReplyAction = defineAction({
  name: "mail.reply.send",
  module: "mails",
  summary: "Envoyer une réponse (ou renvoyer une réponse en échec)",
  effect: "create",
  agents: "validation",
  input: z.object({ id: mailId, reply: z.union([z.object({ retry: z.literal(true) }), draftInputSchema]) }),
  run: async ({ db, actor, meta }, { id, reply }) => {
    if ("retry" in reply) {
      await retryReply(db, id, actor);
      return { draft: null };
    }
    return { draft: await queueReply(db, id, reply, actor, meta) };
  },
});

export const correctTriageAction = defineAction({
  name: "mail.triage.correct",
  module: "mails",
  summary: "Corriger le tri d'un mail (définitif : l'IA ne repasse plus)",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id: mailId, correction: triageCorrectionSchema }),
  run: ({ db, actor }, input) => correctTriage(db, input.id, input.correction, actor),
});

export const requeueTriageAction = defineAction({
  name: "mail.triage.requeue",
  module: "mails",
  summary: "Remettre un mail « en échec » ou « ignoré » dans la file du tri",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: mailId }),
  run: ({ db, actor }, input) => requeueTriage(db, input.id, actor),
});

export const setParcelStatusAction = defineAction({
  name: "mail.parcel.set_status",
  module: "mails",
  summary: "Corriger l'état d'un colis (livré, retourné, annulé…)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: z.uuid(), status: parcelStatusSchema }),
  run: ({ db, actor }, input) => setParcelStatus(db, input.id, input.status, actor),
});

/**
 * Plan unique 21 : une facture notée payée, statut local. Aucun virement, aucune transaction :
 * la dépense arrive par la banque. Une IA ne l'affirme pas seule.
 */
export const markBillPaidAction = defineAction({
  name: "mail.bill.mark_paid",
  module: "mails",
  summary: "Noter une facture reçue par mail comme payée (sans virement)",
  effect: "update",
  agents: "validation",
  input: z.object({ id: mailId }),
  run: ({ db, actor }, input) => markBillPaid(db, input.id, actor),
});

/** Plan unique 22 : la tâche liée à un mail, depuis sa fenêtre ; un mail qui a déjà la sienne la garde. */
export const createMailTaskAction = defineAction({
  name: "mail.task.create",
  module: "mails",
  summary: "Créer la tâche liée à un mail (jamais deux fois)",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id: mailId }),
  run: ({ db, actor }, input) => createTaskFromMail(db, input.id, actor),
});

export const setSenderContextAction = defineAction({
  name: "mail.sender_context.set",
  module: "mails",
  summary: "Relier un expéditeur (adresse ou domaine) à une casquette : ses mails la portent",
  effect: "update",
  agents: "validation",
  input: senderContextSchema,
  run: ({ db, actor }, input) => setSenderContext(db, input, actor),
});

export const removeSenderContextAction = defineAction({
  name: "mail.sender_context.remove",
  module: "mails",
  summary: "Délier un expéditeur de sa casquette (ses mails gardent la leur)",
  effect: "delete",
  agents: "validation",
  input: z.object({ sender: senderSchema }),
  run: async ({ db, actor }, input) => {
    await removeSenderContext(db, input.sender, actor);
    return { removed: true };
  },
});

/** Lot 20 : ce qui attend Alex dans Slack. L'ignorer ou en faire une tâche, une IA le fait seule (comme « traité »). */
const slackWaitingId = z.string().regex(/^(dm|mention):[A-Z0-9:.]+$/);

export const dismissSlackAction = defineAction({
  name: "slack.waiting.dismiss",
  module: "mails",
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
  module: "mails",
  summary: "Faire une tâche « Répondre à … » d'un message Slack, avec son lien",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id: slackWaitingId }),
  run: ({ db, actor }, input) => slackWaitingToTask(db, input.id, actor),
});

export const slackLinksAction = defineAction({
  name: "slack.waiting.links",
  module: "mails",
  summary: "Relier un échange à un contact et à un contexte, choisir une échéance",
  effect: "update",
  agents: "forbidden",
  input: linkInput,
  run: ({ db, actor }, data) => saveLinks(db, data, actor),
});

export const receiveAction = defineAction({
  name: "messages.receive",
  module: "mails",
  summary: "Déposer les nouveaux messages du Mac",
  effect: "create",
  agents: "forbidden",
  tokenScopes: ["messages"],
  input: bridgeInput,
  run: (ctx, input) => receiveMessages(ctx.db, keyringOf(ctx), input, ctx.actor),
});
export const shareAction = defineAction({
  name: "messages.share",
  module: "mails",
  summary: "Garder un extrait partagé",
  effect: "create",
  agents: "forbidden",
  input: shareSchema,
  run: (ctx, input) => shareMessage(ctx.db, keyringOf(ctx), input, ctx.actor),
});
export const deleteSharedAction = defineAction({
  name: "messages.remove",
  module: "mails",
  summary: "Supprimer un extrait partagé",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, { id }) => deleteShared(db, id, actor),
});
