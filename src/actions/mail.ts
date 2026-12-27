import { z } from "zod";
import { discardDraft, draftInputSchema, queueReply, saveDraft } from "../domains/mail/drafts";
import {
  compositionSaveInput,
  compositionSendInput,
  compositionStartInput,
  discardComposition,
  saveComposition,
  sendComposition,
  startComposition,
} from "../domains/mail/compositions";
import { setMailHandled } from "../domains/mail/inbox";
import { addDraftAttachment, attachInput, detachInput, removeDraftAttachment } from "../domains/mail/draft-attachments";
import { deleteStyle, learnStyle, styleScopeInput, styleUpdateInput, updateStyle } from "../domains/writing/style";
import { addLogo, logoInput } from "../domains/mail/logos";
import { deleteSignature, saveSignature, signatureSaveInput } from "../domains/mail/signatures";
import { restoreInput, restoreVersion } from "../domains/mail/draft-versions";
import { queueArchive, retryReply } from "../domains/mail/outbox";
import { markBillPaid } from "../domains/mail/bills";
import { createTaskFromMail } from "../domains/mail/mail-tasks";
import { parcelStatusSchema, setParcelStatus } from "../domains/mail/parcels";
import { removeSenderContext, senderContextSchema, senderSchema, setSenderContext } from "../domains/mail/senders";
import { correctTriage, requeueTriage, triageCorrectionSchema } from "../domains/mail/triage";
import { readInput, setMailRead, setMailStarred, starInput } from "../domains/mail/reading";
import { blockInput, blockSender, unblockSender } from "../domains/mail/blocked";
import { ignoreImportant, importantIgnoreInput } from "../domains/mail/important";
import { applyRule, removeRule, ruleApplyInput, ruleUndoInput, undoRule } from "../domains/mail/rules";
import { startUnsubscribe, unsubscribeInput } from "../domains/mail/unsubscribe-start";
import { manageResults, manageResultsInput } from "../domains/mail/manage-results";
import { manageInput, manageMails, snoozeInput, snoozeMails, undoGroup } from "../domains/mail/manage";
import {
  closeFollowup,
  followupDelayInput,
  followupStartInput,
  followupUpdateInput,
  prepareNudge,
  reopenFollowup,
  setFollowupDelay,
  startFollowup,
  updateFollowup,
} from "../domains/mail/followups";
import { decidePossibleReply, followupDecisionInput } from "../domains/mail/followup-elsewhere";
import { cleanOldMails, mailAgeInput, setMailMaxAge, undoOldMailsCleanup } from "../domains/mail/old-mails";
import { localDate } from "../lib/time";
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

// Communication V7, étape 07 : les nouveaux mails rédigés dans SYLAS (fenêtre de rédaction, boutons).
export const saveCompositionAction = defineAction({
  name: "mail.compose.save",
  module: "mails",
  summary: "Enregistrer un nouveau mail en cours de rédaction (rien n'est envoyé)",
  effect: "update",
  agents: "autonomous",
  input: compositionSaveInput,
  run: ({ db, actor }, input) => saveComposition(db, input, actor),
});

export const startCompositionAction = defineAction({
  name: "mail.compose.start",
  module: "mails",
  summary: "Ouvrir une réponse, une réponse à tous ou un transfert dans la fenêtre de rédaction (rien n'est envoyé)",
  effect: "create",
  agents: "autonomous",
  input: compositionStartInput,
  run: ({ db, actor }, input) => startComposition(db, input, actor),
});

export const attachCompositionAction = defineAction({
  name: "mail.compose.attach",
  module: "mails",
  summary: "Joindre un fichier ou une image du texte à un mail en cours de rédaction (gardé chiffré jusqu'à l'envoi)",
  effect: "create",
  agents: "validation",
  input: attachInput,
  run: (ctx, input) => addDraftAttachment(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const detachCompositionAction = defineAction({
  name: "mail.compose.detach",
  module: "mails",
  summary: "Retirer une pièce jointe ou une image d'un mail en cours de rédaction",
  effect: "delete",
  agents: "validation",
  input: detachInput,
  run: ({ db, actor }, input) => removeDraftAttachment(db, input, actor),
});

export const restoreCompositionAction = defineAction({
  name: "mail.compose.restore",
  module: "mails",
  summary: "Restaurer une version d'un brouillon (le texte seulement : ni destinataires, ni pièces, ni compte ; rien n'est envoyé)",
  effect: "update",
  agents: "autonomous",
  input: restoreInput,
  run: ({ db, actor }, input) => restoreVersion(db, input, actor),
});

// Communication V7, 07C : les signatures d'Alex — son texte, qu'un agent n'écrit pas à sa place.
export const saveSignatureAction = defineAction({
  name: "mail.signature.save",
  module: "mails",
  summary: "Enregistrer une signature (complète ou courte, du compte ou d'un projet)",
  effect: "update",
  agents: "validation",
  input: signatureSaveInput,
  run: ({ db, actor }, input) => saveSignature(db, input, actor),
});

export const deleteSignatureAction = defineAction({
  name: "mail.signature.delete",
  module: "mails",
  summary: "Supprimer une signature",
  effect: "delete",
  agents: "validation",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => deleteSignature(db, input, actor),
});

// Étape 17C : le logo d'une signature, une image choisie par Alex seul.
export const addLogoAction = defineAction({
  name: "mail.logo.add",
  module: "mails",
  summary: "Ajouter un logo pour les signatures de mail",
  effect: "create",
  agents: "forbidden",
  input: logoInput,
  run: (ctx, input) => addLogo(ctx.db, keyringOf(ctx), input, ctx.actor),
});

// Étape 13A : « Mon style personnel » se relève dans les mails envoyés, avec l'accord d'Alex ; une IA n'y touche pas.
export const learnStyleAction = defineAction({
  name: "writing.style.learn",
  module: "mails",
  summary: "Relever ou réinitialiser un profil de style à partir des mails envoyés",
  effect: "update",
  agents: "forbidden",
  input: styleScopeInput,
  run: ({ db, actor }, input) => learnStyle(db, input, actor),
});

export const updateStyleAction = defineAction({
  name: "writing.style.update",
  module: "mails",
  summary: "Corriger, suspendre ou reprendre un profil de style",
  effect: "update",
  agents: "forbidden",
  input: styleUpdateInput,
  run: ({ db, actor }, input) => updateStyle(db, input, actor),
});

export const deleteStyleAction = defineAction({
  name: "writing.style.delete",
  module: "mails",
  summary: "Effacer un profil de style",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => deleteStyle(db, input, actor),
});

export const sendCompositionAction = defineAction({
  name: "mail.compose.send",
  module: "mails",
  summary: "Envoyer un mail rédigé dans SYLAS — nouveau, réponse ou transfert (une seule fois, même après un double clic)",
  effect: "create",
  agents: "validation",
  input: compositionSendInput,
  run: ({ db, actor, meta }, input) => sendComposition(db, input, actor, meta),
});

export const discardCompositionAction = defineAction({
  name: "mail.compose.discard",
  module: "mails",
  summary: "Supprimer un mail en cours de rédaction",
  effect: "delete",
  agents: "validation",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => discardComposition(db, input, actor),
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

// V7 M5 et M7 : lu, non lu et « Important » se répercutent chez le fournisseur. Ce sont les gestes et la
// lecture d'Alex : une IA ne les pose jamais (un mail marqué lu par un agent serait un mail qu'Alex n'a pas vu).
export const setReadAction = defineAction({
  name: "mail.read.set",
  module: "mails",
  summary: "Marquer des mails lus ou non lus, dans SYLAS et chez le fournisseur",
  effect: "update",
  agents: "forbidden",
  input: readInput,
  run: ({ db, actor }, input) => setMailRead(db, input, actor),
});

export const setStarredAction = defineAction({
  name: "mail.star.set",
  module: "mails",
  summary: "Mettre ou retirer l'étoile « Important » de mails, dans SYLAS et chez le fournisseur",
  effect: "update",
  agents: "forbidden",
  input: starInput,
  run: ({ db, actor }, input) => setMailStarred(db, input, actor),
});

// V7 M6 et M7 : les gestes sur une ou plusieurs conversations, annulables 20 secondes, et la mise en attente.
// Ce sont des gestes d'Alex sur sa boîte : aucune IA ne les fait (ranger ou jeter à sa place lui cacherait un mail).
export const manageMailsAction = defineAction({
  name: "mail.manage",
  module: "mails",
  summary:
    "Archiver, mettre à la corbeille, restaurer, signaler comme spam, marquer lu, non lu ou important des mails (annulable 20 secondes)",
  effect: "update",
  agents: "forbidden",
  input: manageInput,
  run: ({ db, actor }, input) => manageMails(db, input, actor),
});

export const manageResultsAction = defineAction({
  name: "mail.manage_results",
  module: "mails",
  summary: "Le même geste sur tous les résultats d'une vue ou d'une recherche, au-delà des lignes visibles",
  effect: "update",
  agents: "forbidden",
  input: manageResultsInput,
  run: ({ db, actor }, input) => manageResults(db, input, actor),
});

export const ignoreImportantAction = defineAction({
  name: "mail.important.ignore",
  module: "mails",
  summary: "Ignorer une suggestion « Important », ou revenir sur ce refus",
  effect: "update",
  agents: "forbidden",
  input: importantIgnoreInput,
  run: ({ db, actor }, input) => ignoreImportant(db, input, actor),
});

export const blockSenderAction = defineAction({
  name: "mail.sender.block",
  module: "mails",
  summary: "Bloquer un expéditeur ou son domaine : ses prochains mails vont dans les Indésirables",
  effect: "update",
  agents: "forbidden",
  input: blockInput,
  run: ({ db, actor }, input) => blockSender(db, input, actor),
});

export const unblockSenderAction = defineAction({
  name: "mail.sender.unblock",
  module: "mails",
  summary: "Débloquer un expéditeur (ses mails déjà rangés restent dans les Indésirables)",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ sender: senderSchema }),
  run: ({ db, actor }, input) => unblockSender(db, input, actor),
});

export const unsubscribeAction = defineAction({
  name: "mail.unsubscribe.start",
  module: "mails",
  summary: "Commencer un désabonnement : la page de l'expéditeur, ou un mail préparé qu'Alex envoie lui-même",
  effect: "update",
  agents: "forbidden",
  input: unsubscribeInput,
  run: ({ db, actor }, input) => startUnsubscribe(db, input, actor),
});

export const applyRuleAction = defineAction({
  name: "mail.rule.apply",
  module: "mails",
  summary: "Classer un fil, une adresse ou un domaine dans un projet ou une catégorie",
  effect: "update",
  agents: "forbidden",
  input: ruleApplyInput,
  run: ({ db, actor }, input) => applyRule(db, input, actor),
});

export const undoRuleAction = defineAction({
  name: "mail.rule.undo",
  module: "mails",
  summary: "Annuler un classement par règle : chaque mail retrouve ce qu'il avait",
  effect: "update",
  agents: "forbidden",
  input: ruleUndoInput,
  run: ({ db, actor }, input) => undoRule(db, input, actor),
});

export const removeRuleAction = defineAction({
  name: "mail.rule.remove",
  module: "mails",
  summary: "Retirer une règle de classement des mails",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeRule(db, input, actor),
});

export const undoMailsAction = defineAction({
  name: "mail.undo",
  module: "mails",
  summary: "Annuler le dernier geste sur des mails, avant son départ chez le fournisseur",
  effect: "update",
  agents: "forbidden",
  input: z.strictObject({ group: z.uuid() }),
  run: ({ db, actor }, input) => undoGroup(db, input.group, actor),
});

export const snoozeMailsAction = defineAction({
  name: "mail.snooze",
  module: "mails",
  summary: "Mettre des conversations en attente jusqu'à un moment choisi, ou lever l'attente",
  effect: "update",
  agents: "forbidden",
  input: snoozeInput,
  run: ({ db, actor }, input) => snoozeMails(db, input, actor),
});

/**
 * Suivis « en attente de réponse » (Communication V7, étape 10A). Aucune de ces actions n'envoie : une relance est un
 * brouillon. Clore, rouvrir ou trancher une « réponse possible » sont des jugements d'Alex : une IA les propose.
 */
export const startFollowupAction = defineAction({
  name: "mail.followup.start",
  module: "mails",
  summary: "Suivre la réponse au dernier mail envoyé dans un fil (tâche en attente)",
  effect: "create",
  agents: "autonomous",
  input: followupStartInput,
  run: ({ db, actor }, input) => startFollowup(db, input, actor),
});

export const updateFollowupAction = defineAction({
  name: "mail.followup.update",
  module: "mails",
  summary: "Régler le délai de relance d'un fil, ou noter ce qui manque encore",
  effect: "update",
  agents: "validation",
  input: followupUpdateInput,
  run: ({ db, actor }, input) => updateFollowup(db, input, actor),
});

export const closeFollowupAction = defineAction({
  name: "mail.followup.close",
  module: "mails",
  summary: "Clore un suivi : plus de réponse attendue",
  effect: "update",
  agents: "validation",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => closeFollowup(db, input, actor),
});

export const reopenFollowupAction = defineAction({
  name: "mail.followup.reopen",
  module: "mails",
  summary: "Rouvrir un suivi clos",
  effect: "update",
  agents: "validation",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => reopenFollowup(db, input, actor),
});

export const nudgeFollowupAction = defineAction({
  name: "mail.followup.nudge",
  module: "mails",
  summary: "Préparer un brouillon de relance (rien n'est envoyé)",
  effect: "create",
  agents: "autonomous",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => prepareNudge(db, input, actor),
});

export const decideFollowupAction = defineAction({
  name: "mail.followup.decide",
  module: "mails",
  summary: "Trancher une réponse possible reçue sur une messagerie",
  effect: "update",
  agents: "validation",
  input: followupDecisionInput,
  run: ({ db, actor }, input) => decidePossibleReply(db, input, actor),
});

/**
 * Vieux mails (27/12/2026). Régler la limite d'âge change ce qu'Aujourd'hui montre et ce que l'IA trie ; le ménage
 * marque traités beaucoup de mails d'un coup : une IA propose, Alex valide. Rien ne part chez le fournisseur.
 */
export const setMailMaxAgeAction = defineAction({
  name: "mail.old.limit.set",
  module: "mails",
  summary: "Régler l'âge au-delà duquel un mail n'est plus proposé ni trié",
  effect: "update",
  agents: "validation",
  input: mailAgeInput,
  run: ({ db, actor }, input) => setMailMaxAge(db, input, actor),
});

export const cleanOldMailsAction = defineAction({
  name: "mail.old.clean",
  module: "mails",
  summary: "Marquer traités les mails plus vieux que la limite d'âge (dans SYLAS seulement)",
  effect: "update",
  agents: "validation",
  input: z.strictObject({}),
  run: ({ db, actor }) => cleanOldMails(db, localDate(), actor),
});

export const undoOldMailsCleanupAction = defineAction({
  name: "mail.old.restore",
  module: "mails",
  summary: "Annuler le dernier ménage des vieux mails",
  effect: "update",
  agents: "validation",
  input: z.strictObject({}),
  run: ({ db, actor }) => undoOldMailsCleanup(db, actor),
});

export const setFollowupDelayAction = defineAction({
  name: "mail.followup.delay.set",
  module: "mails",
  summary: "Régler le délai de relance des mails d'un projet",
  effect: "update",
  agents: "validation",
  input: followupDelayInput,
  run: ({ db, actor }, input) => setFollowupDelay(db, input, actor),
});
