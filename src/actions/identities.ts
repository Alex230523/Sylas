import { z } from "zod";
import { confirmParticipants, confirmParticipantsInput, participationInput, setParticipation } from "../domains/calendar/participants";
import {
  addAffiliation,
  addIdentity,
  addLink,
  addPersonRole,
  affiliationInput,
  affiliationRoleInput,
  clearAffiliationRole,
  clearAffiliationRoleInput,
  setAffiliationRole,
  archiveRelationType,
  archiveRelationTypeInput,
  attachMention,
  attachMentionInput,
  createMention,
  createRelationType,
  decideLink,
  decideLinkInput,
  declareRelation,
  declareRelationInput,
  declareAffiliation,
  declareAffiliationInput,
  endLink,
  endAffiliation,
  endInput,
  endOrganizationProject,
  endPersonRole,
  identityInput,
  linkInput,
  linkOrganizations,
  linkOrganizationToProject,
  mentionInput,
  organizationLinkInput,
  organizationProjectInput,
  personRoleInput,
  relationTypeInput,
  removeIdentity,
  removeLink,
} from "../domains/crm/identities";
import { addSkill, decideSkill, removeSkill, skillDecisionInput, skillInput } from "../domains/crm/skills";
import { factInput, removeFact, saveFact } from "../domains/crm/person-facts";
import { decideOperations, operationsInput } from "../domains/crm/person-operations";
import { bankInput, privateNoteInput, removePrivate, revealBank, saveBank, savePrivateNote } from "../domains/crm/person-secrets";
import { mailCategoriesInput, setMailCategories } from "../domains/mail/categories";
import { localDate } from "../lib/time";
import { defineAction, keyringOf } from "./action";

/**
 * Communication V7, étape 02 : identités et liens du carnet, participation à un événement, catégories
 * d'un mail. Rien ne part vers iCloud ni chez un fournisseur. Une IA peut proposer (validation d'Alex) ;
 * valider une suggestion, retirer, confirmer une rencontre ou un rattachement reste à Alex seul.
 */

const id = z.uuid();

export const createRelationTypeAction = defineAction({
  name: "crm.relation_type.create",
  module: "crm",
  summary: "Ajouter un type de relation personnalisé (ou un couple de types orientés)",
  effect: "create",
  agents: "validation",
  input: relationTypeInput,
  run: ({ db, actor }, input) => createRelationType(db, input, actor),
});

export const archiveRelationTypeAction = defineAction({
  name: "crm.relation_type.archive",
  module: "crm",
  summary: "Retirer un type personnalisé, après avoir choisi celui qui le remplace s'il sert encore",
  effect: "delete",
  agents: "forbidden",
  input: archiveRelationTypeInput,
  run: ({ db, actor }, input) => archiveRelationType(db, input, actor),
});

export const addPersonRoleAction = defineAction({
  name: "crm.role.add",
  module: "crm",
  summary: "Donner un rôle à une personne, pour un projet existant ou hors projet",
  effect: "create",
  agents: "validation",
  input: personRoleInput,
  run: ({ db, actor }, input) => addPersonRole(db, input, actor),
});

export const endPersonRoleAction = defineAction({
  name: "crm.role.end",
  module: "crm",
  summary: "Terminer un rôle (il reste dans l'historique)",
  effect: "update",
  agents: "validation",
  input: endInput,
  run: ({ db, actor }, input) => endPersonRole(db, input, actor),
});

export const createMentionAction = defineAction({
  name: "crm.mention.create",
  module: "crm",
  summary: "Noter une personne sans fiche (« mère de Camille »), hors carnet iCloud",
  effect: "create",
  agents: "validation",
  input: mentionInput,
  run: ({ db, actor }, input) => createMention(db, input, actor),
});

export const attachMentionAction = defineAction({
  name: "crm.mention.attach",
  module: "crm",
  summary: "Rattacher une mention à une fiche ; ses liens et présences la suivent",
  effect: "update",
  agents: "forbidden",
  input: attachMentionInput,
  run: ({ db, actor }, input) => attachMention(db, input, actor),
});

export const addLinkAction = defineAction({
  name: "crm.link.add",
  module: "crm",
  summary: "Relier deux personnes (lien orienté, daté, par projet si besoin)",
  effect: "create",
  agents: "validation",
  input: linkInput,
  // Venu d'une IA, un lien n'est jamais qu'une suggestion : Alex le valide sur la fiche.
  run: ({ db, actor }, input) =>
    addLink(db, actor === "owner" ? input : { ...input, validation: "suggested", source: "suggestion" }, actor),
});

export const decideLinkAction = defineAction({
  name: "crm.link.decide",
  module: "crm",
  summary: "Valider ou écarter un lien suggéré",
  effect: "update",
  agents: "forbidden",
  input: decideLinkInput,
  run: ({ db, actor }, input) => decideLink(db, input, actor),
});

export const removeLinkAction = defineAction({
  name: "crm.link.remove",
  module: "crm",
  summary: "Retirer un lien entre deux personnes",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeLink(db, input.id, actor),
});

export const addIdentityAction = defineAction({
  name: "crm.identity.add",
  module: "crm",
  summary: "Ajouter un profil ou un identifiant de messagerie à une personne",
  effect: "create",
  agents: "validation",
  input: identityInput,
  run: ({ db, actor }, input) => addIdentity(db, input, actor),
});

export const removeIdentityAction = defineAction({
  name: "crm.identity.remove",
  module: "crm",
  summary: "Retirer un profil ou un identifiant d'une personne",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeIdentity(db, input.id, actor),
});

/** Détails d'une fiche (V7, étape 14A) : écrits par Alex seul, une IA n'en propose pas. */
export const saveFactAction = defineAction({
  name: "crm.fact.save",
  module: "crm",
  summary: "Noter ou corriger un détail d'une personne",
  effect: "update",
  agents: "forbidden",
  input: factInput,
  run: ({ db, actor }, input) => saveFact(db, input, actor),
});

export const removeFactAction = defineAction({
  name: "crm.fact.remove",
  module: "crm",
  summary: "Retirer un détail d'une personne",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeFact(db, input.id, actor),
});

/** Rubrique privée (V7, étape 14A) : chiffrée, connexion récente exigée, fermée aux agents. */
const priv = { module: "crm", agents: "forbidden", recentAuth: true } as const;

export const savePrivateNoteAction = defineAction({
  ...priv,
  name: "crm.private.note",
  summary: "Écrire une note privée sur une personne",
  effect: "update",
  input: privateNoteInput,
  run: (ctx, input) => savePrivateNote(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const saveBankAction = defineAction({
  ...priv,
  name: "crm.private.bank",
  summary: "Enregistrer les coordonnées bancaires d'une personne",
  effect: "update",
  input: bankInput,
  run: (ctx, input) => saveBank(ctx.db, keyringOf(ctx), input, ctx.actor),
});

/** Opérations de Finances d'une personne (V7, étape 14C) : un lien se pose ou s'enlève, l'opération ne bouge pas. */
export const decideOperationsAction = defineAction({
  ...priv,
  name: "crm.private.operations",
  summary: "Relier des opérations de Finances à une personne, les écarter ou les dissocier",
  effect: "update",
  input: operationsInput,
  run: ({ db, actor }, input) => decideOperations(db, input, actor),
});

export const revealBankAction = defineAction({
  ...priv,
  name: "crm.private.reveal",
  summary: "Afficher un IBAN en clair",
  effect: "update",
  input: z.object({ id }),
  run: (ctx, input) => revealBank(ctx.db, keyringOf(ctx), input.id, ctx.actor),
});

export const removePrivateAction = defineAction({
  ...priv,
  name: "crm.private.remove",
  summary: "Effacer une note privée ou un compte d'une personne",
  effect: "delete",
  input: z.object({ id }),
  run: (ctx, input) => removePrivate(ctx.db, input.id, ctx.actor),
});

export const addAffiliationAction = defineAction({
  name: "crm.affiliation.add",
  module: "crm",
  summary: "Ajouter une affiliation datée à une organisation",
  effect: "create",
  agents: "validation",
  input: affiliationInput,
  run: ({ db, actor }, input) => addAffiliation(db, input, actor),
});

export const declareAffiliationAction = defineAction({
  name: "crm.affiliation.declare",
  module: "crm",
  summary: "Noter un poste ou une fonction, actuel ou passé",
  effect: "create",
  agents: "forbidden",
  input: declareAffiliationInput,
  run: ({ db, actor }, input) => declareAffiliation(db, input, actor),
});

export const setAffiliationRoleAction = defineAction({
  name: "crm.affiliation.role.set",
  module: "crm",
  summary: "Donner un rôle à une personne dans une organisation (coach, personne de contact…)",
  effect: "update",
  agents: "validation",
  input: affiliationRoleInput,
  run: ({ db, actor }, input) => setAffiliationRole(db, input, actor),
});

export const clearAffiliationRoleAction = defineAction({
  name: "crm.affiliation.role.clear",
  module: "crm",
  summary: "Retirer le rôle d'une personne dans une organisation",
  effect: "update",
  agents: "validation",
  input: clearAffiliationRoleInput,
  run: ({ db, actor }, input) => clearAffiliationRole(db, input, localDate(), actor),
});

export const endAffiliationAction = defineAction({
  name: "crm.affiliation.end",
  module: "crm",
  summary: "Terminer une affiliation (l'ancien employeur reste)",
  effect: "update",
  agents: "validation",
  input: endInput,
  run: ({ db, actor }, input) => endAffiliation(db, input, actor),
});

export const linkOrganizationProjectAction = defineAction({
  name: "crm.organization.project.link",
  module: "crm",
  summary: "Relier une organisation à un projet existant (elle devient suivie)",
  effect: "create",
  agents: "validation",
  input: organizationProjectInput,
  run: ({ db, actor }, input) => linkOrganizationToProject(db, input, actor),
});

export const endOrganizationProjectAction = defineAction({
  name: "crm.organization.project.end",
  module: "crm",
  summary: "Terminer le lien d'une organisation avec un projet",
  effect: "update",
  agents: "validation",
  input: endInput,
  run: ({ db, actor }, input) => endOrganizationProject(db, input, actor),
});

export const linkOrganizationsAction = defineAction({
  name: "crm.organization.link",
  module: "crm",
  summary: "Relier deux organisations (maison mère, partenariat), avec justificatif",
  effect: "create",
  agents: "validation",
  input: organizationLinkInput,
  run: ({ db, actor }, input) => linkOrganizations(db, input, actor),
});

export const setParticipationAction = defineAction({
  name: "agenda.participation.set",
  module: "agenda",
  summary: "Consigner la réponse, la présence ou la rencontre d'une personne à une occurrence (sans invitation)",
  effect: "update",
  // Une rencontre n'existe que si Alex la confirme.
  agents: "forbidden",
  input: participationInput,
  run: ({ db, actor }, input) => setParticipation(db, input, actor),
});

export const confirmParticipantsAction = defineAction({
  name: "agenda.participation.confirm",
  module: "agenda",
  summary: "Relever en lot la présence des personnes cochées à une occurrence passée (sans toucher aux invitations)",
  effect: "update",
  // Présence et rencontre sont des faits qu'Alex confirme : aucun agent ne les déduit.
  agents: "forbidden",
  input: confirmParticipantsInput,
  run: ({ db, actor }, input) => confirmParticipants(db, input, actor),
});

export const setMailCategoriesAction = defineAction({
  name: "mail.categories.set",
  module: "mails",
  summary: "Choisir les catégories d'un mail (vue dans SYLAS ; rien ne bouge chez le fournisseur)",
  effect: "update",
  agents: "validation",
  input: mailCategoriesInput,
  run: ({ db, actor }, input) => setMailCategories(db, input, actor),
});

/** Déclarer un lien depuis une fiche (l'autre peut n'être qu'un libellé). Réservé à Alex : une IA suggère par `crm.link.add`. */
export const declareRelationAction = defineAction({
  name: "crm.relation.declare",
  module: "crm",
  summary: "Déclarer un lien entre une personne et une autre (fiche, mention ou libellé)",
  effect: "create",
  agents: "forbidden",
  input: declareRelationInput,
  run: ({ db, actor }, input) => declareRelation(db, input, actor),
});

/** Terminer un lien (il reste dans l'historique). */
export const endLinkAction = defineAction({
  name: "crm.link.end",
  module: "crm",
  summary: "Terminer un lien entre deux personnes (il reste dans l'historique)",
  effect: "update",
  agents: "validation",
  input: endInput,
  run: ({ db, actor }, input) => endLink(db, input, actor),
});

export const addSkillAction = defineAction({
  name: "crm.skill.add",
  module: "crm",
  summary: "Noter une compétence sur une fiche (renseignée ; seul Alex la confirme)",
  effect: "create",
  agents: "validation",
  input: skillInput,
  run: ({ db, actor }, input) => addSkill(db, input, actor),
});

export const decideSkillAction = defineAction({
  name: "crm.skill.decide",
  module: "crm",
  summary: "Confirmer une compétence, ou trancher une suggestion",
  effect: "update",
  agents: "forbidden",
  input: skillDecisionInput,
  run: ({ db, actor }, input) => decideSkill(db, input, actor),
});

export const removeSkillAction = defineAction({
  name: "crm.skill.remove",
  module: "crm",
  summary: "Retirer une compétence d'une fiche",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id }),
  run: ({ db, actor }, input) => removeSkill(db, input.id, actor),
});
