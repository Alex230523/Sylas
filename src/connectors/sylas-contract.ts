import { z } from "zod";
import { API_KEY_PATTERN, CAPABILITIES } from "../../packages/contrat-sylas/contrat";
import { replaceMetrics, upsertHubRequest, upsertHubTask, type AppContext } from "../domains/hub/sync";
import { pushHubOutbox } from "../domains/hub/close";
import { createContractClient } from "./sylas-contract/client";
import type { ConnectorDefinition } from "./types";

/**
 * Connecteur « Application du méga hub (contrat SYLAS) », ADR 0021 : un
 * connecteur par application (Powerchair Manager, Prêt, Volte…). Ajouter une
 * application ne demande aucun code : son adresse et sa clé SYLAS suffisent.
 *
 * - sync (toutes les 5 minutes, automatisation « Méga hub synchronisé ») :
 *   tâches et demandes changées depuis la dernière fois, indicateurs ;
 * - push : fermetures de tâches validées par Alex.
 */
export const appUrlSchema = z
  .url()
  .max(500)
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
  }, "adresse https:// attendue");

export const contractConfigSchema = z.object({
  baseUrl: appUrlSchema,
  appId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(60),
  appUrl: z.string().max(500).nullable().default(null),
  capabilities: z.array(z.enum(CAPABILITIES)).default([]),
});
export const contractSecretsSchema = z.object({ apiKey: z.string().regex(API_KEY_PATTERN, "clé SYLAS invalide (sylas_app_…)") });

type Config = z.infer<typeof contractConfigSchema>;
type Secrets = z.infer<typeof contractSecretsSchema>;

const cursorSchema = z.object({ tasksSince: z.string().nullable().default(null), requestsSince: z.string().nullable().default(null) });

export type ContractDeps = { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> };

/** Plus récente des dates vues (ISO) : point de départ de la synchronisation suivante. */
function latest(current: string | null, candidate: string): string {
  return !current || new Date(candidate) > new Date(current) ? new Date(candidate).toISOString() : current;
}

/**
 * Marge de relecture. Une modification validée en retard dans l'application
 * (transaction longue, horloge un peu en arrière) porte une date déjà
 * dépassée par la lecture précédente : relire les 10 dernières minutes la
 * rattrape. Relire deux fois le même élément ne change rien (upsert).
 */
export const REREAD_MARGIN_MS = 10 * 60_000;
function since(cursor: string | null): string | null {
  return cursor ? new Date(Date.parse(cursor) - REREAD_MARGIN_MS).toISOString() : null;
}

export function sylasContractConnector(deps: ContractDeps = {}): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "sylas-contract",
    module: "mega-hub",
    label: "Application du méga hub (contrat SYLAS)",
    description: "Tâches, demandes des utilisateurs et indicateurs d'une application d'Alex ; fermeture d'une tâche après validation.",
    configSchema: contractConfigSchema,
    secretsSchema: contractSecretsSchema,
    defaultIntervalMinutes: 5,

    async sync(ctx) {
      const client = createContractClient({
        baseUrl: ctx.config.baseUrl,
        apiKey: ctx.secrets.apiKey,
        fetch: deps.fetch,
        signal: ctx.signal,
        sleep: deps.sleep,
      });
      const info = await client.info();
      if (info.app.id !== ctx.config.appId) throw new Error(`l'adresse répond pour une autre application (${info.app.id})`);
      const raw = ctx.cursor ? (JSON.parse(ctx.cursor) as unknown) : {};
      const cursor = cursorSchema.parse(raw);
      const app: AppContext = {
        connectorId: ctx.connectorId,
        appId: info.app.id,
        appName: info.app.name,
        contextId: ctx.contextId,
        actor: `connector:${ctx.connectorId}`,
      };
      const counts = { created: 0, updated: 0 };
      const count = (outcome: "created" | "updated" | "unchanged") => {
        if (outcome === "created") counts.created++;
        if (outcome === "updated") counts.updated++;
      };
      if (info.capabilities.includes("tasks")) {
        for await (const page of client.tasks(since(cursor.tasksSince))) {
          for (const task of page) {
            count(await upsertHubTask(ctx.client, app, task));
            cursor.tasksSince = latest(cursor.tasksSince, task.updatedAt);
          }
        }
      }
      if (info.capabilities.includes("requests")) {
        for await (const page of client.requests(since(cursor.requestsSince))) {
          for (const request of page) {
            count(await upsertHubRequest(ctx.client, app, request));
            cursor.requestsSince = latest(cursor.requestsSince, request.updatedAt);
          }
        }
      }
      if (info.capabilities.includes("metrics")) await replaceMetrics(ctx.client, ctx.connectorId, await client.metrics());
      // Libellé, adresse et capacités suivent ce que l'application annonce.
      await ctx.client.query(`UPDATE connectors SET label = $2, config = config || $3::jsonb WHERE id = $1`, [
        ctx.connectorId,
        info.app.name,
        JSON.stringify({ appUrl: info.app.url, capabilities: info.capabilities }),
      ]);
      return { cursor: JSON.stringify(cursor), counts };
    },

    async push(ctx) {
      const client = createContractClient({
        baseUrl: ctx.config.baseUrl,
        apiKey: ctx.secrets.apiKey,
        fetch: deps.fetch,
        signal: ctx.signal,
        sleep: deps.sleep,
      });
      const result = await pushHubOutbox(ctx.pool, ctx.connectorId, (remoteId, requestId) => client.closeTask(remoteId, requestId), {
        actor: `connector:${ctx.connectorId}`,
        logger: ctx.logger,
      });
      return { pushed: result.pushed, conflicts: 0 };
    },
  };
}

export const sylasContract = sylasContractConnector();
