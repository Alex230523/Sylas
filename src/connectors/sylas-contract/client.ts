import type { z } from "zod";
import {
  closeTaskResponseSchema,
  CONTRACT_PATHS,
  infoSchema,
  metricsSchema,
  requestPageSchema,
  taskPageSchema,
  type Info,
  type Metric,
  type Request,
  type Task,
} from "../../../packages/contrat-sylas/contrat";
import { ApiStatusError, createBearerFetch } from "../http-json";
import { ConnectorAuthError } from "../types";

/**
 * Client du contrat SYLAS (packages/contrat-sylas) : SYLAS lit les tâches,
 * demandes et indicateurs d'une application, et ferme une tâche validée par
 * Alex. Chaque réponse est validée par le schéma du contrat : une application
 * qui répond hors contrat est signalée clairement, sans plantage.
 */
export type ContractClientOptions = {
  /** Adresse de l'application (https://app.example.test) ; l'API est sous /api/sylas/v1. */
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
};

export function apiBase(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/api/sylas/v1`;
}

/**
 * Où une réponse s'écarte du contrat : le chemin du champ et le type d'écart
 * (« champ items.3.dueOn, invalid_type »), jamais la valeur reçue — le message
 * est gardé dans l'état du connecteur et montré à Alex.
 */
export function contractGap(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "";
  return ` : champ ${issue.path.length ? issue.path.map(String).join(".") : "(racine)"}, ${issue.code}`;
}

export type ContractClient = ReturnType<typeof createContractClient>;

export function createContractClient(options: ContractClientOptions) {
  const request = createBearerFetch({
    baseUrl: apiBase(options.baseUrl),
    service: "Application",
    authHint: "crée une nouvelle clé SYLAS dans l'application et colle-la dans Réglages › Applications",
    fetch: options.fetch,
    signal: options.signal,
    sleep: options.sleep,
    maxAttempts: 3,
    getToken: async () => options.apiKey,
  });

  async function get<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
    const { status, data } = await request<unknown>(path);
    if (status === 404) throw new ApiStatusError("l'application ne connaît pas cette route du contrat SYLAS (HTTP 404)", 404);
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new Error(`réponse hors contrat SYLAS (${path.split("?")[0]}${contractGap(parsed.error)})`);
    return parsed.data;
  }

  async function* pages<T>(
    path: string,
    schema: typeof taskPageSchema | typeof requestPageSchema,
    updatedSince: string | null,
  ): AsyncGenerator<T[]> {
    let cursor: string | null = null;
    for (let page = 0; page < 50; page++) {
      const params = new URLSearchParams({ limit: "200" });
      if (updatedSince) params.set("updatedSince", updatedSince);
      if (cursor) params.set("cursor", cursor);
      const data = await get(`${path}?${params}`, schema);
      yield data.items as T[];
      cursor = data.nextCursor;
      if (!cursor) return;
    }
  }

  return {
    async info(): Promise<Info> {
      try {
        return await get(CONTRACT_PATHS.info, infoSchema);
      } catch (error) {
        // Une clé refusée se lit ici en premier : message adapté au méga hub.
        if (error instanceof ConnectorAuthError)
          throw new ConnectorAuthError(
            "clé refusée par l'application : crée une nouvelle clé SYLAS dans l'application et colle-la dans Réglages › Applications",
          );
        throw error;
      }
    },
    tasks: (updatedSince: string | null) => pages<Task>(CONTRACT_PATHS.tasks, taskPageSchema, updatedSince),
    requests: (updatedSince: string | null) => pages<Request>(CONTRACT_PATHS.requests, requestPageSchema, updatedSince),
    async metrics(): Promise<Metric[]> {
      return (await get(CONTRACT_PATHS.metrics, metricsSchema)).metrics;
    },
    /** Ferme une tâche ; `null` si l'application ne la connaît pas (404). */
    async closeTask(taskId: string, requestId: string): Promise<Task | null> {
      const { status, data } = await request<unknown>(CONTRACT_PATHS.closeTask(taskId), {
        method: "POST",
        body: { requestId },
        // Idempotent par contrat (requestId) : peut être rejoué sans risque.
        idempotent: true,
      });
      if (status === 404) return null;
      const parsed = closeTaskResponseSchema.safeParse(data);
      if (!parsed.success) throw new Error(`réponse hors contrat SYLAS (fermeture de tâche${contractGap(parsed.error)})`);
      return parsed.data.task;
    },
  };
}
