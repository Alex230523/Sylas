import { z } from "zod";
import { withTransaction } from "../lib/db";
import { nicknameInput, setNickname } from "../domains/crm/person-facts";
import { addressBookUpdateSchema, updateAddressBook } from "../domains/crm/address-books";
import { addInteractionNote, deleteInteractionNote, interactionNoteSchema } from "../domains/crm/interactions";
import { encounterInput, encounterPatchInput, recordEncounter, removeFromEncounter, updateEncounter } from "../domains/crm/encounters";
import { createOrganization, organizationInputSchema, organizationPatchSchema, updateOrganization } from "../domains/crm/organizations";
import { retryContactOutboxEntry } from "../domains/crm/outbox";
import { createPerson, deletePerson, personInputSchema, personPatchSchema, updatePerson } from "../domains/crm/people";
import { addRelationship, relationshipInputSchema, removeRelationship } from "../domains/crm/relationships";
import { importContacts, importInput, undoImport, undoImportInput } from "../domains/crm/import";
import { importLinkedinConnections, setPersonLinkedin } from "../domains/crm/linkedin";
import { decideDuplicate, duplicateDecisionSchema, mergeInputSchema, mergePeople, undoMerge } from "../domains/crm/merge";
import { decideQueueItem, queueDecisionSchema, undoChangeSchema, undoFieldChange } from "../domains/crm/completion";
import {
  answerPlacementQuestion,
  arrangeInput,
  arrangeNetwork,
  groupImportanceInput,
  placementAnswerInput,
  proximityInput,
  mainGroupInput,
  networkOrganizationInput,
  showOrganization,
  setGroupImportance,
  setMainGroup,
  setProximity,
} from "../domains/crm/network";
import { photoInput, removePhoto, setPhoto } from "../domains/crm/photos";
import {
  acceptProposals,
  acceptProposalsInput,
  attachProposal,
  attachProposalInput,
  dismissProposals,
  dismissProposalsInput,
} from "../domains/crm/proposals";
import { defineAction, keyringOf } from "./action";

/**
 * Actions du CRM (lot 15). ADR 0050 : une fiche de personne part dans les
 * contacts iCloud d'Alex, donc la créer, la modifier ou la supprimer
 * demande sa validation, comme le réglage d'un carnet. Ce qui reste dans
 * SYLAS (organisation, échange noté, relation) une IA peut l'ajouter seule ;
 * en retirer demande la validation.
 */

const id = z.uuid();

export const createPersonAction = defineAction({
  name: "crm.person.create",
  module: "crm",
  summary: "Créer une personne (dans les contacts iCloud si un carnet est branché)",
  effect: "create",
  agents: "validation",
  // Le surnom est propre à SYLAS : il s'écrit dans la même transaction que la fiche, jamais dans iCloud.
  input: z.object({ nickname: nicknameInput }).and(personInputSchema),
  run: ({ db, actor }, { nickname, ...input }) =>
    withTransaction(db, async (client) => {
      const person = await createPerson(client, input, actor);
      if (nickname) await setNickname(client, person.id, nickname, actor);
      return person;
    }),
});

export const updatePersonAction = defineAction({
  name: "crm.person.update",
  module: "crm",
  summary: "Modifier une personne (la fiche part vers iCloud)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, patch: personPatchSchema, nickname: nicknameInput }),
  run: ({ db, actor }, input) =>
    withTransaction(db, async (client) => {
      const person = await updatePerson(client, input.id, input.patch, actor);
      if (input.nickname !== undefined) await setNickname(client, input.id, input.nickname, actor);
      return person;
    }),
});

export const deletePersonAction = defineAction({
  name: "crm.person.delete",
  module: "crm",
  summary: "Supprimer une personne (dans iCloud aussi)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor, meta }, input) => deletePerson(db, input.id, actor, meta),
});

export const createOrganizationAction = defineAction({
  name: "crm.organization.create",
  module: "crm",
  summary: "Créer une organisation (ou retrouver celle de ce nom)",
  effect: "create",
  agents: "autonomous",
  input: organizationInputSchema,
  run: ({ db, actor }, input) => createOrganization(db, input, actor),
});

export const updateOrganizationAction = defineAction({
  name: "crm.organization.update",
  module: "crm",
  summary: "Modifier une organisation (site, domaine des mails, notes, contexte)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: organizationPatchSchema }),
  run: ({ db, actor }, input) => updateOrganization(db, input.id, input.patch, actor),
});

export const addInteractionAction = defineAction({
  name: "crm.interaction.add",
  module: "crm",
  summary: "Noter un échange avec une personne (appel, message, rencontre)",
  effect: "create",
  agents: "autonomous",
  input: interactionNoteSchema.extend({ personId: id }),
  run: ({ db, actor }, { personId, ...note }) => addInteractionNote(db, personId, note, actor),
});

export const deleteInteractionAction = defineAction({
  name: "crm.interaction.delete",
  module: "crm",
  summary: "Retirer un échange noté à la main",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.string().regex(/^\d{1,18}$/) }),
  run: ({ db, actor }, input) => deleteInteractionNote(db, input.id, actor),
});

// Communication V7, C6 : une rencontre est un fait qu'Alex confirme ; aucun agent ne la note ni ne la corrige.
export const recordEncounterAction = defineAction({
  name: "crm.encounter.record",
  module: "crm",
  summary: "Noter une rencontre (« Je l'ai croisé »), ou rejoindre une rencontre proche déjà notée",
  effect: "create",
  agents: "forbidden",
  input: encounterInput,
  run: ({ db, actor }, input) => recordEncounter(db, input, actor),
});

export const updateEncounterAction = defineAction({
  name: "crm.encounter.update",
  module: "crm",
  summary: "Corriger une rencontre (le compte rendu commun à toutes ses personnes)",
  effect: "update",
  agents: "forbidden",
  input: encounterPatchInput,
  run: ({ db, actor }, input) => updateEncounter(db, input, actor),
});

export const removeFromEncounterAction = defineAction({
  name: "crm.encounter.remove",
  module: "crm",
  summary: "Retirer une personne d'une rencontre (la rencontre disparaît avec sa dernière personne)",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id, personId: id }),
  run: ({ db, actor }, input) => removeFromEncounter(db, input, actor),
});

export const addRelationshipAction = defineAction({
  name: "crm.relationship.add",
  module: "crm",
  summary: "Relier deux personnes",
  effect: "create",
  agents: "autonomous",
  input: relationshipInputSchema.extend({ personId: id }),
  run: ({ db, actor }, { personId, ...relation }) => addRelationship(db, personId, relation, actor),
});

export const removeRelationshipAction = defineAction({
  name: "crm.relationship.remove",
  module: "crm",
  summary: "Retirer une relation entre deux personnes",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeRelationship(db, input.id, actor),
});

export const updateAddressBookAction = defineAction({
  name: "crm.address_book.update",
  module: "crm",
  summary: "Régler un carnet de contacts (synchronisation, carnet par défaut)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, settings: addressBookUpdateSchema }),
  run: ({ db, actor, meta }, input) => updateAddressBook(db, input.id, input.settings, actor, meta),
});

export const retryContactOutboxAction = defineAction({
  name: "crm.outbox.retry",
  module: "crm",
  summary: "Relancer un envoi vers iCloud passé « en échec »",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: z.string().regex(/^\d{1,18}$/) }),
  run: ({ db, actor, meta }, input) => retryContactOutboxEntry(db, input.id, actor, meta),
});

/**
 * Lot 20 : le lien LinkedIn d'une personne reste dans SYLAS (pas envoyé à
 * iCloud) : une IA peut le poser seule. Relire tout l'export de LinkedIn
 * touche beaucoup de fiches d'un coup : c'est Alex qui le lance.
 */
export const setLinkedinAction = defineAction({
  name: "crm.person.set_linkedin",
  module: "crm",
  summary: "Poser ou retirer le lien LinkedIn d'une personne (reste dans SYLAS)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, url: z.string().max(300).nullable() }),
  run: ({ db, actor }, input) => setPersonLinkedin(db, input.id, input.url, actor),
});

export const importLinkedinAction = defineAction({
  name: "crm.linkedin.import",
  module: "crm",
  summary: "Relier les contacts à leur profil LinkedIn depuis l'export « Connections »",
  effect: "update",
  agents: "validation",
  input: z.object({ csv: z.string().min(1).max(5_000_000) }),
  run: ({ db, actor }, input) => importLinkedinConnections(db, input.csv, actor),
});

/** Un fichier entier d'un coup, avec un choix par ligne : seul Alex le lance. */
export const importContactsAction = defineAction({
  name: "crm.contacts.import",
  module: "crm",
  summary: "Importer des contacts depuis un fichier Excel, CSV ou vCard, ligne par ligne",
  effect: "create",
  agents: "forbidden",
  input: importInput,
  run: ({ db, actor }, input) => importContacts(db, input, actor),
});

export const undoImportAction = defineAction({
  name: "crm.contacts.undo_import",
  module: "crm",
  summary: "Retirer les fiches créées par un import et restées intactes",
  effect: "delete",
  agents: "forbidden",
  input: undoImportInput,
  run: ({ db, actor }, input) => undoImport(db, input, actor),
});

/** Plan unique 35 : ignorer ou reporter une paire de doublons possibles (rien n'est modifié dans les fiches). */
export const decideDuplicateAction = defineAction({
  name: "crm.duplicate.decide",
  module: "crm",
  summary: "Ignorer ou reporter un doublon possible",
  effect: "update",
  agents: "validation",
  input: duplicateDecisionSchema,
  run: ({ db, actor }, input) => decideDuplicate(db, input, actor),
});

/** Plan unique 35 : fusionner deux fiches. Une IA ne fusionne jamais : c'est l'accord d'Alex. */
export const mergePeopleAction = defineAction({
  name: "crm.person.merge",
  module: "crm",
  summary: "Fusionner deux fiches (et, si demandé, supprimer la fiche en double dans iCloud)",
  effect: "update",
  agents: "forbidden",
  input: mergeInputSchema,
  run: ({ db, actor, meta }, input) => mergePeople(db, input, actor, meta),
});

export const undoMergeAction = defineAction({
  name: "crm.merge.undo",
  module: "crm",
  summary: "Annuler une fusion de fiches",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id }),
  run: ({ db, actor, meta }, input) => undoMerge(db, input.id, actor, meta),
});

/**
 * Communication V7, étape 08B : répondre à une question de la file « À compléter ». Confirmer ou corriger peut
 * écrire dans une fiche iCloud : une IA ne le fait jamais seule, c'est la réponse d'Alex.
 */
export const decideQueueAction = defineAction({
  name: "crm.queue.decide",
  module: "crm",
  summary: "Répondre à une question « À compléter » (confirmer, corriger, je ne sais pas, plus tard, ne plus demander)",
  effect: "update",
  agents: "validation",
  input: queueDecisionSchema,
  run: ({ db, actor }, input) => decideQueueItem(db, input, actor),
});

/** Remettre l'ancienne valeur d'un champ complété ou corrigé depuis la file. */
export const undoFieldChangeAction = defineAction({
  name: "crm.change.undo",
  module: "crm",
  summary: "Annuler un complément de fiche (remettre l'ancienne valeur)",
  effect: "update",
  agents: "validation",
  input: undoChangeSchema,
  run: ({ db, actor }, input) => undoFieldChange(db, input, actor),
});

/** Communication V7, étape 09B : placer une personne sur une couronne de « Mon réseau » (placement privé). */
/** La photo d'une personne (V7, étape 14B) : choisie par Alex seul, elle ne quitte pas SYLAS. */
export const setPhotoAction = defineAction({
  name: "crm.photo.set",
  module: "crm",
  summary: "Mettre une photo sur la fiche d'une personne",
  effect: "update",
  agents: "forbidden",
  input: photoInput,
  run: ({ db, actor }, input) => setPhoto(db, input, actor),
});

export const removePhotoAction = defineAction({
  name: "crm.photo.remove",
  module: "crm",
  summary: "Retirer la photo choisie pour une personne",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removePhoto(db, input.id, actor),
});

export const setProximityAction = defineAction({
  name: "crm.network.proximity",
  module: "crm",
  summary: "Placer une personne sur une couronne de « Mon réseau » (ou la rendre à la suggestion)",
  effect: "update",
  agents: "validation",
  input: proximityInput,
  run: ({ db, actor }, input) => setProximity(db, input, actor),
});

/** Place à l'écran seulement (16C) : rien à proposer par une IA. */
export const arrangeNetworkAction = defineAction({
  name: "crm.network.arrange",
  module: "crm",
  summary: "Déplacer des bulles de « Mon réseau », figer la disposition ou la remettre en place",
  effect: "update",
  agents: "forbidden",
  input: arrangeInput,
  run: ({ db, actor }, input) => arrangeNetwork(db, input, actor),
});

export const answerPlacementAction = defineAction({
  name: "crm.network.answer",
  module: "crm",
  summary: "Répondre à une question sur la place d'une personne dans « Mon réseau »",
  effect: "update",
  agents: "forbidden",
  input: placementAnswerInput,
  run: ({ db, actor }, input) => answerPlacementQuestion(db, input, actor),
});

/** Le groupe principal d'une personne : la zone où sa bulle se pose. */
export const setMainGroupAction = defineAction({
  name: "crm.network.main_group",
  module: "crm",
  summary: "Choisir le groupe principal d'une personne dans « Mon réseau »",
  effect: "update",
  agents: "forbidden",
  input: mainGroupInput,
  run: ({ db, actor }, input) => setMainGroup(db, input, actor),
});

/** Montrer une organisation comme un groupe de la carte. */
export const showOrganizationAction = defineAction({
  name: "crm.network.organization",
  module: "crm",
  summary: "Montrer une organisation dans « Mon réseau », ou l'en retirer",
  effect: "update",
  agents: "forbidden",
  input: networkOrganizationInput,
  run: ({ db, actor }, input) => showOrganization(db, input, actor),
});

/** L'importance d'un groupe pour Alex, par dimension (personnelle, professionnelle, vie actuelle). */
export const setGroupImportanceAction = defineAction({
  name: "crm.network.importance",
  module: "crm",
  summary: "Régler l'importance d'un groupe de « Mon réseau »",
  effect: "update",
  agents: "validation",
  input: groupImportanceInput,
  run: ({ db, actor }, input) => setGroupImportance(db, input, actor),
});

// Fiches proposées (29/12/2026) : c'est Alex qui choisit qui entre dans son carnet. Un agent peut préparer,
// jamais décider seul : une fiche créée part dans iCloud.
export const acceptProposalsAction = defineAction({
  name: "crm.proposals.accept",
  module: "crm",
  summary: "Créer les fiches choisies parmi les personnes proposées (mails et conversations)",
  effect: "create",
  agents: "validation",
  input: acceptProposalsInput,
  run: (ctx, input) => acceptProposals(ctx.db, keyringOf(ctx), input, ctx.actor),
});
export const attachProposalAction = defineAction({
  name: "crm.proposals.attach",
  module: "crm",
  summary: "Relier une personne proposée à une fiche qui existe déjà",
  effect: "update",
  agents: "validation",
  input: attachProposalInput,
  run: (ctx, input) => attachProposal(ctx.db, keyringOf(ctx), input, ctx.actor),
});
export const dismissProposalsAction = defineAction({
  name: "crm.proposals.dismiss",
  module: "crm",
  summary: "Écarter des personnes proposées : elles ne reviennent plus",
  effect: "update",
  agents: "validation",
  input: dismissProposalsInput,
  run: ({ db, actor }, input) => dismissProposals(db, input, actor),
});
