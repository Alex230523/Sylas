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
