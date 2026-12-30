import { z } from "zod";
import {
  analyzeCoverage,
  applyCoverageEnd,
  confirmCoverageField,
  coverageConfirmSchema,
  coverageFieldSchema,
  coverageKindSchema,
  coverageLinkSchema,
  deleteCoverage,
  linkAmendment,
  setCoverageField,
  setCoverageKind,
  startManualCoverage,
} from "../domains/documents/coverage";
import {
  claimInputSchema,
  claimProofSchema,
  claimReminderSchema,
  claimStatusSchema,
  createClaim,
  deleteClaim,
  setClaimProof,
  setClaimReminder,
  setClaimStatus,
} from "../domains/documents/claims";
import {
  acceptHint,
  activateCoverage,
  activateSchema,
  annexLinkSchema,
  annexTaskSchema,
  dismissHint,
  linkAnnex,
  requestAnnexTask,
} from "../domains/documents/employment";
import { addDocumentPerson, documentPersonInput } from "../domains/documents/people";
import { defineAction, keyringOf } from "./action";

/**
 * Fiches de couverture des documents (plan unique 37). Zone protégée comme le
 * coffre : connexion récente, et aucun agent n'y écrit. La lecture du contrat
 * se fait sur place ; les réponses ne portent jamais une valeur lue.
 */
const coverage = { module: "documents", agents: "forbidden", recentAuth: true } as const;
const documentId = z.object({ documentId: z.uuid() });

export const analyzeCoverageAction = defineAction({
  ...coverage,
  name: "documents.coverage.analyze",
  summary: "Lire un contrat de couverture sur place (sans IA ni envoi)",
  effect: "update",
  input: documentId,
  run: (ctx, input) => analyzeCoverage(ctx.db, keyringOf(ctx), input.documentId, ctx.actor, ctx.meta),
});

export const startManualCoverageAction = defineAction({
  ...coverage,
  name: "documents.coverage.manual",
  summary: "Ouvrir une fiche de couverture à remplir à la main",
  effect: "create",
  input: documentId.extend({ kind: z.enum(["contract", "amendment"]).default("contract") }),
  run: (ctx, input) => startManualCoverage(ctx.db, keyringOf(ctx), input.documentId, input.kind, ctx.actor),
});

export const setCoverageFieldAction = defineAction({
  ...coverage,
  name: "documents.coverage.field.set",
  summary: "Corriger ou saisir une valeur d'une fiche de couverture",
  effect: "update",
  input: coverageFieldSchema,
  run: (ctx, input) => setCoverageField(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const confirmCoverageFieldAction = defineAction({
  ...coverage,
  name: "documents.coverage.field.confirm",
  summary: "Marquer une valeur proposée comme vérifiée",
  effect: "update",
  input: coverageConfirmSchema,
  run: (ctx, input) => confirmCoverageField(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const linkAmendmentAction = defineAction({
  ...coverage,
  name: "documents.coverage.link",
  summary: "Rattacher un avenant à son contrat",
  effect: "update",
  input: coverageLinkSchema,
  run: ({ db, actor }, input) => linkAmendment(db, input, actor),
});

export const setCoverageKindAction = defineAction({
  ...coverage,
  name: "documents.coverage.kind",
  summary: "Dire si le document est un contrat ou un avenant",
  effect: "update",
  input: coverageKindSchema,
  run: ({ db, actor }, input) => setCoverageKind(db, input, actor),
});

export const applyCoverageEndAction = defineAction({
  ...coverage,
  name: "documents.coverage.apply_end",
  summary: "Poser la fin de couverture vérifiée comme échéance du document",
  effect: "update",
  input: documentId,
  run: async (ctx, input) => ({ expiresOn: await applyCoverageEnd(ctx.db, keyringOf(ctx), input.documentId, ctx.actor) }),
});

export const deleteCoverageAction = defineAction({
  ...coverage,
  name: "documents.coverage.delete",
  summary: "Supprimer la fiche de couverture (le document reste)",
  effect: "delete",
  input: documentId,
  run: ({ db, actor, meta }, input) => deleteCoverage(db, input.documentId, actor, meta),
});

// ── Plan unique 38 : assurance de l'employeur et remboursements ─────────────

export const acceptHintAction = defineAction({
  ...coverage,
  name: "documents.coverage.hint.accept",
  summary: "Faire d'une assurance relevée dans un contrat de travail une couverture à confirmer",
  effect: "create",
  input: documentId,
  run: (ctx, input) => acceptHint(ctx.db, keyringOf(ctx), input.documentId, ctx.actor),
});

export const dismissHintAction = defineAction({
  ...coverage,
  name: "documents.coverage.hint.dismiss",
  summary: "Écarter une assurance relevée dans un contrat de travail",
  effect: "update",
  input: documentId,
  run: (ctx, input) => dismissHint(ctx.db, keyringOf(ctx), input.documentId, ctx.actor),
});

export const annexTaskAction = defineAction({
  ...coverage,
  name: "documents.coverage.annex_task",
  summary: "Ajouter une tâche pour demander l'annexe d'assurance à l'employeur",
  effect: "create",
  input: annexTaskSchema,
  run: async (ctx, input) => ({ id: await requestAnnexTask(ctx.db, keyringOf(ctx), input, ctx.actor) }),
});

export const linkAnnexAction = defineAction({
  ...coverage,
  name: "documents.coverage.annex",
  summary: "Relier l'annexe qui décrit l'assurance de l'employeur",
  effect: "update",
  input: annexLinkSchema,
  run: ({ db, actor }, input) => linkAnnex(db, input, actor),
});

export const activateCoverageAction = defineAction({
  ...coverage,
  name: "documents.coverage.activate",
  summary: "Activer une couverture d'employeur dont les garanties sont vérifiées",
  effect: "update",
  input: activateSchema,
  run: (ctx, input) => activateCoverage(ctx.db, keyringOf(ctx), input, ctx.actor, ctx.meta),
});

export const createClaimAction = defineAction({
  ...coverage,
  name: "documents.claim.create",
  summary: "Ouvrir une demande de remboursement (rien n'est envoyé)",
  effect: "create",
  input: claimInputSchema,
  run: (ctx, input) => createClaim(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const setClaimStatusAction = defineAction({
  ...coverage,
  name: "documents.claim.status",
  summary: "Noter l'état d'une demande de remboursement",
  effect: "update",
  input: claimStatusSchema,
  run: (ctx, input) => setClaimStatus(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const setClaimProofAction = defineAction({
  ...coverage,
  name: "documents.claim.proof",
  summary: "Cocher un justificatif d'une demande de remboursement",
  effect: "update",
  input: claimProofSchema,
  run: (ctx, input) => setClaimProof(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const setClaimReminderAction = defineAction({
  ...coverage,
  name: "documents.claim.reminder",
  summary: "Annuler ou rétablir le rappel d'une demande de remboursement",
  effect: "update",
  input: claimReminderSchema,
  run: (ctx, input) => setClaimReminder(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const deleteClaimAction = defineAction({
  ...coverage,
  name: "documents.claim.delete",
  summary: "Supprimer une demande de remboursement",
  effect: "delete",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor, meta }, input) => deleteClaim(db, input.id, actor, meta),
});

// Personne citée par un document lu (29/12/2026). Une fiche créée part dans iCloud : un agent ne le décide pas seul.
export const addDocumentPersonAction = defineAction({
  name: "documents.person.add",
  module: "documents",
  summary: "Ajouter aux contacts une personne citée par un document lu, et la relier au document",
  effect: "create",
  agents: "validation",
  input: documentPersonInput,
  run: (ctx, input) => addDocumentPerson(ctx.db, keyringOf(ctx), input, ctx.actor),
});
