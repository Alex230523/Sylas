import { z } from "zod";
import { accountConsentSchema, budgetContextSchema, setAccountConsent, setBudgetContext } from "../connectors/finance-accounts";
import {
  budgetSettingsPatchSchema,
  createFixedCost,
  deleteFixedCost,
  fixedCostPatchSchema,
  fixedCostSchema,
  updateBudgetSettings,
  updateFixedCost,
} from "../domains/budget/budget";
import { advanceSchema, markAdvance } from "../domains/finances/advances";
import { acceptSuggestion, rejectSuggestion, setTransactionCategory, undoAutoCategory } from "../domains/finances/categories";
import { financeSettingsPatchSchema, updateFinanceSettings } from "../domains/finances/settings";
import { acceptAllSchema, acceptProposals, retryFailedWrites } from "../domains/finances/proposals";
import { createIssue, issueInputSchema, issuePatchSchema, removeIssue, updateIssue } from "../domains/finances/property-issues";
import {
  createMovement,
  createRule,
  movementInputSchema,
  removeMovement,
  removeRule,
  ruleInputSchema,
} from "../domains/finances/property-ledger";
import {
  chargeInputSchema,
  chargePatchSchema,
  createCharge,
  createLease,
  createLoan,
  createProperty,
  leaseInputSchema,
  leasePatchSchema,
  loanInputSchema,
  loanPatchSchema,
  propertyInputSchema,
  propertyPatchSchema,
  removeCharge,
  removeLease,
  removeLoan,
  removeProperty,
  updateCharge,
  updateLease,
  updateLoan,
  updateProperty,
} from "../domains/finances/properties";
import { defineAction } from "./action";

/**
 * Actions des finances (lot 15) et du budget de SYLAS (ADR 0044).
 *
 * ADR 0050 : une IA classe les transactions seule — son classement est
 * marqué « par Claude », donc annulable d'un geste — et propose les
 * décisions d'argent (avance, coût fixe, réglage d'un budget suivi) à la
 * validation d'Alex. Elle ne tranche jamais ses propres propositions, ne
 * défait pas ce qu'Alex lui reproche, et ne touche ni à ses propres limites
 * (seuil et plafond du classement automatique) ni au plafond du budget.
 */

const transactionId = z.uuid();
const connectorId = z.string().min(1).max(60);

export const categorizeTransactionAction = defineAction({
  name: "finances.transaction.categorize",
  module: "finances",
  summary: "Classer une transaction (puis l'écrire dans Actual)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: transactionId, categoryId: z.string().min(1).max(100).nullable() }),
  run: ({ db, actor, principal }, input) =>
    setTransactionCategory(db, input.id, input.categoryId, principal.kind === "agent" ? "claude" : "alex", actor),
});

export const decideSuggestionAction = defineAction({
  name: "finances.suggestion.decide",
  module: "finances",
  summary: "Accepter ou écarter la catégorie proposée par Claude",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id: transactionId, decision: z.enum(["accepter", "ecarter"]) }),
  run: ({ db, actor }, input) =>
    input.decision === "accepter" ? acceptSuggestion(db, input.id, actor) : rejectSuggestion(db, input.id, actor),
});

/**
 * Plan unique 22 : « Tout valider » le lot montré dans la fenêtre « À valider », et seulement lui.
 * Interdit à une IA comme la décision une par une : c'est le choix d'Alex.
 */
export const acceptAllSuggestionsAction = defineAction({
  name: "finances.suggestion.accept_all",
  module: "finances",
  summary: "Valider d'un coup les catégories proposées par Claude (le lot montré)",
  effect: "update",
  agents: "forbidden",
  input: acceptAllSchema,
  run: ({ db, actor }, input) => acceptProposals(db, input.itemIds, actor),
});

/** Plan unique 22 : relancer seulement les écritures vers Actual restées en échec. */
export const retryFailedWritesAction = defineAction({
  name: "finances.writes.retry_failed",
  module: "finances",
  summary: "Relancer les catégories qui n'ont pas pu être écrites dans Actual",
  effect: "update",
  agents: "autonomous",
  input: z.object({}),
  run: ({ db, actor }) => retryFailedWrites(db, actor),
});

export const undoAutoCategoryAction = defineAction({
  name: "finances.auto_category.undo",
  module: "finances",
  summary: "Annuler un classement fait seul par Claude",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id: transactionId }),
  run: ({ db, actor }, input) => undoAutoCategory(db, input.id, actor),
});

export const markAdvanceAction = defineAction({
  name: "finances.advance.mark",
  module: "finances",
  summary: "Marquer une dépense comme avancée pour une entité (tâche « Se faire rembourser »)",
  effect: "update",
  agents: "validation",
  input: advanceSchema.extend({ id: transactionId }),
  run: ({ db, actor, meta }, { id, ...input }) => markAdvance(db, id, input, actor, meta),
});

export const setBudgetContextAction = defineAction({
  name: "finances.budget.set_context",
  module: "finances",
  summary: "Changer l'entité d'un budget suivi (ses transactions suivent)",
  effect: "update",
  agents: "validation",
  input: budgetContextSchema.extend({ connectorId }),
  run: ({ db, actor, meta }, { connectorId: id, ...input }) => setBudgetContext(db, id, input, actor, meta),
});

export const setAccountConsentAction = defineAction({
  name: "finances.account.set_consent",
  module: "finances",
  summary: "Noter la date du consentement donné à la banque pour un compte",
  effect: "update",
  agents: "validation",
  input: accountConsentSchema.extend({ connectorId, remoteId: z.string().min(1).max(100) }),
  run: ({ db, actor, meta }, { connectorId: id, remoteId, ...consent }) => setAccountConsent(db, id, remoteId, consent, actor, meta),
});

export const updateFinanceSettingsAction = defineAction({
  name: "finances.settings.update",
  module: "finances",
  summary: "Régler le classement par Claude (seuil, plafond) et la synchro bancaire",
  effect: "update",
  agents: "forbidden",
  input: financeSettingsPatchSchema,
  run: ({ db, actor, meta }, input) => updateFinanceSettings(db, input, actor, meta),
});

export const updateBudgetSettingsAction = defineAction({
  name: "budget.settings.update",
  module: "socle",
  summary: "Changer les plafonds du budget de SYLAS (global, IA, taux)",
  effect: "update",
  agents: "forbidden",
  input: budgetSettingsPatchSchema,
  run: ({ db, actor, meta }, input) => updateBudgetSettings(db, input, actor, meta),
});

export const createFixedCostAction = defineAction({
  name: "budget.fixed_cost.create",
  module: "socle",
  summary: "Ajouter un coût fixe au budget de SYLAS",
  effect: "create",
  agents: "validation",
  input: fixedCostSchema,
  run: async ({ db, actor, meta }, input) => ({ id: await createFixedCost(db, input, actor, meta) }),
});

export const updateFixedCostAction = defineAction({
  name: "budget.fixed_cost.update",
  module: "socle",
  summary: "Modifier un coût fixe (montant, suspendu…)",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.uuid(), patch: fixedCostPatchSchema }),
  run: ({ db, actor, meta }, input) => updateFixedCost(db, input.id, input.patch, actor, meta),
});

export const deleteFixedCostAction = defineAction({
  name: "budget.fixed_cost.delete",
  module: "socle",
  summary: "Retirer un coût fixe",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor, meta }, input) => deleteFixedCost(db, input.id, actor, meta),
});

/**
 * Biens immobiliers (ADR 0068). Une IA peut préparer une fiche, un bail ou
 * une charge, mais rien ne s'écrit sans la validation d'Alex : ce sont ses
 * chiffres et ses contrats. Retirer un bien lui est interdit.
 */
export const createPropertyAction = defineAction({
  name: "finances.property.create",
  module: "finances",
  summary: "Ajouter un bien immobilier (possédé, loué ou à l'étude)",
  effect: "create",
  agents: "validation",
  input: propertyInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createProperty(db, input, actor) }),
});

export const updatePropertyAction = defineAction({
  name: "finances.property.update",
  module: "finances",
  summary: "Modifier la fiche d'un bien immobilier",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.uuid(), patch: propertyPatchSchema }),
  run: ({ db, actor }, input) => updateProperty(db, input.id, input.patch, actor),
});

export const removePropertyAction = defineAction({
  name: "finances.property.remove",
  module: "finances",
  summary: "Retirer un bien immobilier",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor, meta }, input) => removeProperty(db, input.id, actor, meta),
});

export const createLeaseAction = defineAction({
  name: "finances.lease.create",
  module: "finances",
  summary: "Ajouter un bail à un bien (locataire ou bailleur, loyer, dates)",
  effect: "create",
  agents: "validation",
  input: leaseInputSchema.extend({ propertyId: z.uuid() }),
  run: async ({ db, actor }, { propertyId, ...input }) => ({ id: await createLease(db, propertyId, input, actor) }),
});

export const updateLeaseAction = defineAction({
  name: "finances.lease.update",
  module: "finances",
  summary: "Modifier un bail (loyer, dates, départ)",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.uuid(), patch: leasePatchSchema }),
  run: ({ db, actor }, input) => updateLease(db, input.id, input.patch, actor),
});

export const removeLeaseAction = defineAction({
  name: "finances.lease.remove",
  module: "finances",
  summary: "Retirer un bail",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeLease(db, input.id, actor),
});

export const createPropertyChargeAction = defineAction({
  name: "finances.property_charge.create",
  module: "finances",
  summary: "Ajouter une charge récurrente à un bien",
  effect: "create",
  agents: "validation",
  input: chargeInputSchema.extend({ propertyId: z.uuid() }),
  run: async ({ db, actor }, { propertyId, ...input }) => ({ id: await createCharge(db, propertyId, input, actor) }),
});

export const updatePropertyChargeAction = defineAction({
  name: "finances.property_charge.update",
  module: "finances",
  summary: "Modifier une charge récurrente d'un bien",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.uuid(), patch: chargePatchSchema }),
  run: ({ db, actor }, input) => updateCharge(db, input.id, input.patch, actor),
});

export const removePropertyChargeAction = defineAction({
  name: "finances.property_charge.remove",
  module: "finances",
  summary: "Retirer une charge récurrente d'un bien",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeCharge(db, input.id, actor),
});

/** Prêt d'un bien (ADR 0069) : même règle que le bail et la charge, sur validation pour une IA. */
export const createPropertyLoanAction = defineAction({
  name: "finances.property_loan.create",
  module: "finances",
  summary: "Ajouter un prêt à un bien (capital, taux, durée)",
  effect: "create",
  agents: "validation",
  input: loanInputSchema.extend({ propertyId: z.uuid() }),
  run: async ({ db, actor }, { propertyId, ...input }) => ({ id: await createLoan(db, propertyId, input, actor) }),
});

export const updatePropertyLoanAction = defineAction({
  name: "finances.property_loan.update",
  module: "finances",
  summary: "Modifier le prêt d'un bien",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.uuid(), patch: loanPatchSchema }),
  run: ({ db, actor }, input) => updateLoan(db, input.id, input.patch, actor),
});

export const removePropertyLoanAction = defineAction({
  name: "finances.property_loan.remove",
  module: "finances",
  summary: "Retirer le prêt d'un bien",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeLoan(db, input.id, actor),
});

/**
 * Problèmes et travaux d'un bien (ADR 0070). Une IA peut noter un problème ou
 * le mettre à jour sur validation ; elle ne le retire pas (cela annule sa tâche).
 */
export const createPropertyIssueAction = defineAction({
  name: "finances.property_issue.create",
  module: "finances",
  summary: "Noter un problème ou des travaux sur un bien (avec sa tâche)",
  effect: "create",
  agents: "validation",
  input: issueInputSchema.extend({ propertyId: z.uuid() }),
  run: async ({ db, actor }, { propertyId, ...input }) => ({ id: await createIssue(db, propertyId, input, actor) }),
});

export const updatePropertyIssueAction = defineAction({
  name: "finances.property_issue.update",
  module: "finances",
  summary: "Mettre à jour un problème d'un bien (état, coût, qui paie, artisan)",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.uuid(), patch: issuePatchSchema }),
  run: ({ db, actor }, input) => updateIssue(db, input.id, input.patch, actor),
});

export const removePropertyIssueAction = defineAction({
  name: "finances.property_issue.remove",
  module: "finances",
  summary: "Retirer un problème d'un bien",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeIssue(db, input.id, actor),
});

/**
 * Montants réels d'un bien (ADR 0071) : un mouvement saisi à la main, une règle
 * de rattachement des transactions. Sur validation pour une IA.
 */
export const createPropertyMovementAction = defineAction({
  name: "finances.property_movement.create",
  module: "finances",
  summary: "Saisir un montant reçu ou payé pour un bien (hors Actual)",
  effect: "create",
  agents: "validation",
  input: movementInputSchema.extend({ propertyId: z.uuid() }),
  run: async ({ db, actor }, { propertyId, ...input }) => ({ id: await createMovement(db, propertyId, input, actor) }),
});

export const removePropertyMovementAction = defineAction({
  name: "finances.property_movement.remove",
  module: "finances",
  summary: "Retirer un montant saisi à la main pour un bien",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeMovement(db, input.id, actor),
});

export const createPropertyRuleAction = defineAction({
  name: "finances.property_rule.create",
  module: "finances",
  summary: "Rattacher à un bien les transactions dont le libellé contient un texte",
  effect: "create",
  agents: "validation",
  input: ruleInputSchema.extend({ propertyId: z.uuid() }),
  run: async ({ db, actor }, { propertyId, ...input }) => ({ id: await createRule(db, propertyId, input, actor) }),
});

export const removePropertyRuleAction = defineAction({
  name: "finances.property_rule.remove",
  module: "finances",
  summary: "Retirer une règle de rattachement d'un bien",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeRule(db, input.id, actor),
});
