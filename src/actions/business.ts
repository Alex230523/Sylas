import { z } from "zod";
import {
  allowanceCapSchema,
  allowanceSchema,
  archiveFunding,
  createAllowance,
  createFunding,
  createPayout,
  deleteAllowance,
  deletePayout,
  fundingPatchSchema,
  fundingSchema,
  payoutSchema,
  saveAllowanceCap,
  updateFunding,
} from "../domains/business/business";
import { markProjectSeen, projectSettingsInput, setProjectSettings } from "../domains/business/projects";
import {
  addInstallment,
  installmentSchema,
  linkReceipt,
  receiptSchema,
  removeInstallment,
  unlinkReceipt,
} from "../domains/business/club-finance";
import {
  linkPayoutReceipt,
  payoutPatchSchema,
  payoutReceiptSchema,
  setTaxValidation,
  taxValidationSchema,
  unlinkPayoutReceipt,
  updatePayout,
} from "../domains/business/personal-income";
import { localDate } from "../lib/time";
import { defineAction } from "./action";

/**
 * Actions des fenêtres de projet (lot 14B). Ce sont des écritures d'argent :
 * une IA peut les préparer, Alex les valide (ADR 0050). Elles appartiennent
 * au module « cockpit » (la page Aujourd'hui, d'où les fenêtres s'ouvrent).
 */

const id = z.object({ id: z.uuid() });

export const saveAllowanceCapAction = defineAction({
  name: "business.allowance_cap.save",
  module: "cockpit",
  summary: "Saisir ou corriger le plafond annuel d'un régime de défraiement",
  effect: "update",
  agents: "validation",
  input: allowanceCapSchema,
  run: ({ db, actor, meta }, input) => saveAllowanceCap(db, input, actor, meta),
});

export const createAllowanceAction = defineAction({
  name: "business.allowance.create",
  module: "cockpit",
  summary: "Noter une journée défrayée",
  effect: "create",
  agents: "validation",
  input: allowanceSchema,
  run: ({ db, actor, meta }, input) => createAllowance(db, input, actor, meta),
});

export const deleteAllowanceAction = defineAction({
  name: "business.allowance.delete",
  module: "cockpit",
  summary: "Retirer une journée défrayée",
  effect: "delete",
  agents: "validation",
  input: id,
  run: ({ db, actor, meta }, input) => deleteAllowance(db, input.id, actor, meta),
});

export const createFundingAction = defineAction({
  name: "business.funding.create",
  module: "cockpit",
  summary: "Ajouter un sponsor ou un subside",
  effect: "create",
  agents: "validation",
  input: fundingSchema,
  run: ({ db, actor, meta }, input) => createFunding(db, input, actor, meta),
});

export const updateFundingAction = defineAction({
  name: "business.funding.update",
  module: "cockpit",
  summary: "Modifier un sponsor ou un subside",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.uuid(), patch: fundingPatchSchema }),
  run: ({ db, actor, meta }, input) => updateFunding(db, input.id, input.patch, actor, meta),
});

export const archiveFundingAction = defineAction({
  name: "business.funding.archive",
  module: "cockpit",
  summary: "Sortir un sponsor ou un subside de la liste",
  effect: "delete",
  agents: "validation",
  input: id,
  run: ({ db, actor, meta }, input) => archiveFunding(db, input.id, actor, meta),
});

/** Plan unique 32 : une tranche attendue d'un sponsor ou d'un subside (date et montant). */
export const addInstallmentAction = defineAction({
  name: "business.funding.installment.add",
  module: "cockpit",
  summary: "Ajouter une tranche attendue à un sponsor ou un subside",
  effect: "create",
  agents: "validation",
  input: installmentSchema,
  run: ({ db, actor, meta }, input) => addInstallment(db, input, actor, meta),
});

export const removeInstallmentAction = defineAction({
  name: "business.funding.installment.remove",
  module: "cockpit",
  summary: "Retirer une tranche attendue",
  effect: "delete",
  agents: "validation",
  input: id,
  run: ({ db, actor, meta }, input) => removeInstallment(db, input.id, actor, meta),
});

/** Plan unique 32 : une rentrée du compte du club reconnue comme le versement d'un financement (une seule fois). */
export const linkReceiptAction = defineAction({
  name: "business.funding.receipt.link",
  module: "cockpit",
  summary: "Rapprocher une rentrée du compte du club d'un sponsor ou d'un subside",
  effect: "update",
  agents: "validation",
  input: receiptSchema,
  run: ({ db, actor, meta }, input) => linkReceipt(db, input, actor, meta),
});

export const unlinkReceiptAction = defineAction({
  name: "business.funding.receipt.unlink",
  module: "cockpit",
  summary: "Défaire le rapprochement d'une rentrée",
  effect: "update",
  agents: "validation",
  input: z.strictObject({ transactionItemId: z.uuid() }),
  run: ({ db, actor, meta }, input) => unlinkReceipt(db, input.transactionItemId, actor, meta),
});

export const createPayoutAction = defineAction({
  name: "business.payout.create",
  module: "cockpit",
  summary: "Noter un versement reçu d'une société (droits d'auteur, dividende…)",
  effect: "create",
  agents: "validation",
  input: payoutSchema,
  run: ({ db, actor, meta }, input) => createPayout(db, input, actor, meta),
});

export const deletePayoutAction = defineAction({
  name: "business.payout.delete",
  module: "cockpit",
  summary: "Retirer un versement",
  effect: "delete",
  agents: "validation",
  input: id,
  run: ({ db, actor, meta }, input) => deletePayout(db, input.id, actor, meta),
});

/** Plan unique 34 : corriger un versement (montant, date, précompte, nature). */
export const updatePayoutAction = defineAction({
  name: "business.payout.update",
  module: "cockpit",
  summary: "Corriger un versement reçu d'une société",
  effect: "update",
  agents: "validation",
  input: z.strictObject({ id: z.uuid(), patch: payoutPatchSchema }),
  run: ({ db, actor, meta }, input) => updatePayout(db, input.id, input.patch, actor, meta),
});

/** Plan unique 34 : reconnaître la rentrée du compte personnel qui correspond à un versement. */
export const linkPayoutReceiptAction = defineAction({
  name: "business.payout.receipt.link",
  module: "cockpit",
  summary: "Rapprocher un versement d'une rentrée du compte personnel",
  effect: "update",
  agents: "validation",
  input: payoutReceiptSchema,
  run: ({ db, actor, meta }, input) => linkPayoutReceipt(db, input, actor, meta),
});

export const unlinkPayoutReceiptAction = defineAction({
  name: "business.payout.receipt.unlink",
  module: "cockpit",
  summary: "Défaire le rapprochement d'un versement",
  effect: "update",
  agents: "validation",
  input: z.strictObject({ payoutId: z.uuid() }),
  run: ({ db, actor, meta }, input) => unlinkPayoutReceipt(db, input.payoutId, actor, meta),
});

/** Plan unique 34 : un repère fiscal n'entre dans un calcul qu'une fois validé par Alex. Une IA ne le valide pas. */
export const setTaxValidationAction = defineAction({
  name: "business.tax_param.validate",
  module: "cockpit",
  summary: "Valider ou dévalider un repère fiscal (plafond, taux) pour une année",
  effect: "update",
  agents: "forbidden",
  input: taxValidationSchema,
  run: ({ db, actor, meta }, input) => setTaxValidation(db, input, localDate(), actor, meta),
});

/** Plan unique 28 : le statut (actif, en attente, archivé) et l'étoile d'un projet. Comme tout le module, une IA le propose, Alex valide. */
export const setProjectSettingsAction = defineAction({
  name: "business.project.settings",
  module: "cockpit",
  summary: "Changer le statut ou l'étoile d'un projet (la casquette ne change pas)",
  effect: "update",
  agents: "validation",
  input: projectSettingsInput,
  run: ({ db, actor }, input) => setProjectSettings(db, input, actor),
});

/**
 * Plan unique 29 : la fenêtre d'un projet note qu'Alex l'a ouverte (la carte résume ce qui a changé
 * depuis). Rien à proposer pour une IA : une visite est un geste d'Alex.
 */
export const markProjectSeenAction = defineAction({
  name: "business.project.seen",
  module: "cockpit",
  summary: "Noter l'ouverture de la fenêtre d'un projet",
  effect: "update",
  agents: "forbidden",
  input: z.strictObject({ contextId: z.string().trim().min(1).max(60) }),
  run: async ({ db, actor }, input) => ({ noted: await markProjectSeen(db, input.contextId, actor) }),
});
