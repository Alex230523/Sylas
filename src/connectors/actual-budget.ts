import { z } from "zod";
import { pushBudget } from "../domains/finances/categories";
import { ActualAuthError, ActualBudgetMissingError, type ActualRemote } from "../domains/finances/remote";
import { pullBudget } from "../domains/finances/sync";
import { createActualRemote } from "./actual/api";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Actual Budget » (ADR 0026) — un connecteur par budget suivi
 * (perso, Tigerstorm, Prêt), dont le contexte est celui de l'entité.
 *
 * - `sync` (toutes les 15 minutes) : lit le budget entier (comptes, catégories,
 *   transactions, budget du mois) et met la copie de SYLAS à jour ;
 * - `push` (toutes les 30 secondes, et avant chaque lecture) : écrit dans Actual
 *   les catégories choisies dans SYLAS, puis demande la synchro bancaire
 *   quand c'est l'heure. Ne touche pas Actual quand il n'y a rien à faire.
 *
 * Actual tourne sur le NAS (profil Docker « finances ») ; `serverUrl` est son
 * adresse sur le réseau Docker (http://actual:5006), `publicUrl` celle qu'Alex
 * ouvre dans son navigateur (liens « Ouvrir dans Actual »).
 */
export const actualBudgetConfigSchema = z.object({
  serverUrl: z.url().max(300),
  publicUrl: z.url().max(300).nullable().default(null),
  syncId: z.string().min(1).max(100),
  budgetName: z.string().min(1).max(200),
});
export const actualBudgetSecretsSchema = z.object({
  password: z.string().min(1).max(500),
  encryptionPassword: z.string().max(500).nullable().default(null),
});

type Config = z.infer<typeof actualBudgetConfigSchema>;
type Secrets = z.infer<typeof actualBudgetSecretsSchema>;
export type ActualRemoteFactory = (config: Config, secrets: Secrets) => ActualRemote;

async function authGuard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ActualAuthError) throw new ConnectorAuthError(error.message);
    if (error instanceof ActualBudgetMissingError) throw new ConnectorAuthError(error.message);
    throw error;
  }
}

export function actualBudgetConnector(
  createRemote: ActualRemoteFactory = (config, secrets) =>
    createActualRemote({ serverUrl: config.serverUrl, password: secrets.password, encryptionPassword: secrets.encryptionPassword }),
  now: () => Date = () => new Date(),
): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "actual-budget",
    module: "finances",
    label: "Actual Budget",
    description: "Un budget d'Actual (perso, Tigerstorm, Prêt) : comptes, catégories et transactions, synchro bancaire Enable Banking.",
    configSchema: actualBudgetConfigSchema,
    secretsSchema: actualBudgetSecretsSchema,
    defaultIntervalMinutes: 15,

    sync: (ctx) =>
      authGuard(async () => {
        const result = await createRemote(ctx.config, ctx.secrets).withBudget(ctx.config.syncId, (budget) =>
          pullBudget(ctx.client, budget, {
            connectorId: ctx.connectorId,
            contextId: ctx.contextId,
            actor: `connector:${ctx.connectorId}`,
            now: now(),
          }),
        );
        if (result.removed) ctx.logger.info("transactions disparues d'Actual, archivées", { removed: result.removed });
        return {
          counts: { created: result.created, updated: result.updated + result.removed },
          consentExpiresAt: result.consentExpiresAt,
          continueSoon: result.continueSoon,
        };
      }),

    push: (ctx) =>
      authGuard(() =>
        pushBudget(ctx.pool, createRemote(ctx.config, ctx.secrets), {
          connectorId: ctx.connectorId,
          syncId: ctx.config.syncId,
          budgetName: ctx.config.budgetName,
          actor: `connector:${ctx.connectorId}`,
          now: now(),
          logger: ctx.logger,
        }),
      ),
  };
}

export const actualBudget = actualBudgetConnector();
