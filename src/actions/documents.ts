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
