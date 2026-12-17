import { ZodError } from "zod";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { anthropicSettings, type EnvSource } from "../lib/env";
import { notify } from "../lib/notifications/notifications";
import { localDate } from "../lib/time";
import {
  createClaudeClient,
  ProviderApiError,
  responseText,
  type ApiMessage,
  type ContentBlock,
  type MessagesResponse,
  type ProviderClient,
  type TextBlock,
  type ToolDefinition,
} from "./claude";
import { createOllamaClient } from "./ollama";
import { plan, type ProviderId, type ProviderSettings, type Route, type Target } from "./policy";
import { loadProviders, loadRoute } from "./routing";
import { releaseAiReservation, reserveAiBudget, usdToEur } from "./budget";
import { costUsd, estimateTokens, isKnownModel, PURPOSES, thinkingFor, worstCaseCostUsd, type Purpose } from "./models";
import { loadPriceGrid } from "./prices";
import { redactSensitive, totalRedactions } from "./redact";
import { monthStart, resolveApiKey } from "./settings";

/**
 * Passerelle unique vers l'IA (ADR 0017, ADR 0048). TOUT appel à l'IA passe par ici :
 *
 * 1. politique des données (lot 18) : la route de l'usage (modèle préféré,
 *    secours ; par défaut, son modèle Claude) est filtrée par ce que chaque
 *    fournisseur peut recevoir (`policy.ts`) ; si aucun ne le peut,
 *    AiUnavailableError (« policy »), et rien ne part ;
 * 2. pour Claude : clé du serveur ou de Réglages › IA, sinon AiUnavailableError ;
 *    plafond mensuel en euros (ADR 0044), le coût maximal de l'appel RÉSERVÉ
 *    sous verrou avant l'appel (src/ai/budget.ts), remplacé par le coût réel
 *    dans la même transaction. Un modèle local (Ollama) ne coûte rien ;
 * 3. masquage : IBAN, cartes, numéros nationaux… retirés de tout ce qu'envoie
 *    l'utilisateur (src/ai/redact.ts), quel que soit le fournisseur ;
 * 4. appel ; si le fournisseur est indisponible (clé, plafond, réseau, panne),
 *    le secours de la route est essayé ;
 * 5. journal : une ligne dans ai_calls par appel parti (fournisseur, modèle,
 *    jetons, coût, durée) et une dans l'audit, JAMAIS le contenu échangé.
 *
 * La passerelle prend un Pool, pas une transaction : un appel prend quelques
 * secondes, il ne doit jamais retenir une transaction ouverte.
 */
export type AiDeps = {
  keyring: Keyring;
  env?: EnvSource;
  /** Client Claude à utiliser (les tests passent un faux) ; sinon créé avec la clé résolue. */
  client?: ProviderClient;
  /** Client Ollama à utiliser (tests) ; sinon créé avec l'adresse de Réglages › IA. */
  ollamaClient?: ProviderClient;
  fetch?: typeof fetch;
  now?: () => Date;
};

/** L'IA ne peut pas être appelée : pas de clé, plafond du mois atteint, ou politique des données. */
export class AiUnavailableError extends Error {
  constructor(
    readonly reason: "no_key" | "budget" | "policy",
    message: string,
  ) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

/** L'appel a eu lieu mais sa réponse est inutilisable (refus, JSON invalide, réponse coupée, erreur d'API). */
export class AiCallError extends Error {
  constructor(
    message: string,
    /** Le fournisseur était en panne (réseau, erreur d'API) : le secours de la route peut être essayé. */
    readonly providerFailed = false,
  ) {
    super(message);
    this.name = "AiCallError";
  }
}

export type AiRequest = {
  purpose: Purpose;
  /** Consignes système (écrites par SYLAS, jamais de contenu externe). */
  system: string;
  messages: ApiMessage[];
  tools?: ToolDefinition[];
  /** Réponse attendue en JSON conforme à ce schéma (sorties structurées de l'API). */
  jsonSchema?: Record<string, unknown>;
  maxTokens: number;
  actor: Actor;
  itemId?: string | null;
  signal?: AbortSignal;
  /** Impose un modèle au lieu de la route (jeu de test du tri) ; la politique des données s'applique quand même. */
  target?: Target;
};

export type AiResult = {
  response: MessagesResponse;
  costUsd: number;
  costEur: number;
  callId: string;
  redactions: number;
  provider: ProviderId;
};

const CACHEABLE_SYSTEM_CHARS = 1200;

export async function callClaude(pool: Pool, deps: AiDeps, request: AiRequest): Promise<AiResult> {
  const env = deps.env ?? process.env;
  const route: Route = request.target ? { primary: request.target, fallback: null } : await loadRoute(pool, request.purpose);
  const providers = await loadProviders(pool, env);
  const { targets, refused } = plan(request.purpose, route, providers);
  if (!targets.length) {
    throw new AiUnavailableError("policy", `aucun fournisseur permis pour cet usage : ${refused.map((r) => r.reason).join(" ; ")}`);
  }
  let last: unknown = null;
  for (const target of targets) {
    try {
      return target.provider === "ollama"
        ? await callOllama(pool, deps, request, target, providers)
        : await callAnthropic(pool, deps, request, target.model);
    } catch (error) {
      const fallsBack =
        (error instanceof AiUnavailableError && error.reason !== "policy") || (error instanceof AiCallError && error.providerFailed);
      if (!fallsBack) throw error;
      last = error;
    }
  }
  throw last;
}

async function callAnthropic(pool: Pool, deps: AiDeps, request: AiRequest, model: string): Promise<AiResult> {
  const now = deps.now?.() ?? new Date();
  const env = deps.env ?? process.env;
  const { effort } = PURPOSES[request.purpose];
  const apiKey = await resolveApiKey(pool, deps.keyring, env);
  if (!apiKey) throw new AiUnavailableError("no_key", "clé API Claude absente : ajoute-la dans Réglages › IA");

  const { messages, redactions } = redactMessages(request.messages);
  // Prompt système assez long : mis en cache chez Anthropic (le tri en lot coûte alors 10 fois moins cher en entrée).
  const system: TextBlock[] = [
    request.system.length >= CACHEABLE_SYSTEM_CHARS
      ? { type: "text", text: request.system, cache_control: { type: "ephemeral" } }
      : { type: "text", text: request.system },
  ];

  const prices = await loadPriceGrid(pool);
  const worstCaseUsd = worstCaseCostUsd(
    model,
    estimateTokens(JSON.stringify([system, messages, request.tools ?? []])),
    request.maxTokens,
    prices,
  );
  const reservation = await reserveAiBudget(pool, { purpose: request.purpose, worstCaseUsd, now });
  if (!reservation) {
    await notify(pool, {
      level: "warning",
      title: "Plafond mensuel de l'IA atteint",
      body: "SYLAS n'appelle plus Claude jusqu'au 1er du mois prochain. Le plafond se règle dans Réglages › Budget.",
      href: "/reglages/budget",
      source: "system",
      dedupeKey: `ai-budget-${localDate(now).slice(0, 7)}`,
      push: true,
    });
    throw new AiUnavailableError("budget", "plafond mensuel de l'IA atteint (Réglages › Budget)");
  }
  try {
    const client = deps.client ?? createClaudeClient({ apiKey, baseUrl: anthropicSettings(env).baseUrl, fetch: deps.fetch });
    const started = Date.now();
    let response: MessagesResponse;
    try {
      response = await client.messages(
        {
          model,
          max_tokens: request.maxTokens,
          system,
          messages,
          ...(request.tools?.length ? { tools: request.tools } : {}),
          thinking: isKnownModel(model) ? thinkingFor(model) : { type: "disabled" },
          output_config: {
            effort,
            ...(request.jsonSchema ? { format: { type: "json_schema" as const, schema: request.jsonSchema } } : {}),
          },
        },
        request.signal,
      );
    } catch (error) {
      const apiError = error instanceof ProviderApiError ? error : null;
      await record(pool, {
        at: now,
        request,
        provider: "anthropic",
        model,
        status: "error",
        usage: null,
        durationMs: Date.now() - started,
        requestId: apiError?.requestId ?? null,
        error: apiError?.message ?? "appel interrompu",
        redactions,
        reservationId: reservation.id,
      });
      throw new AiCallError(apiError?.message ?? "appel à Claude interrompu", !request.signal?.aborted);
    }

    const refused = response.stop_reason === "refusal";
    const usage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
    };
    const cost = costUsd(response.model || model, usage, prices);
    const costEur = usdToEur(cost, reservation.settings);
    const callId = await record(pool, {
      at: now,
      request,
      provider: "anthropic",
      model: response.model || model,
      status: refused ? "refused" : "ok",
      usage: { ...usage, cost, costEur },
      durationMs: Date.now() - started,
      requestId: response.requestId,
      error: refused ? "Claude a refusé de répondre" : null,
      redactions,
      reservationId: reservation.id,
    });
    const { spentEur, capEur } = reservation;
    if (spentEur < capEur * 0.8 && spentEur + costEur >= capEur * 0.8) {
      await notify(pool, {
        level: "info",
        title: "80 % du plafond de l'IA utilisé ce mois-ci",
        href: "/reglages/budget",
        source: "system",
        dedupeKey: `ai-budget-80-${localDate(now).slice(0, 7)}`,
      });
    }
    // Un refus n'appelle pas le secours : un autre modèle ne doit pas servir à contourner un refus.
    if (refused) throw new AiCallError("Claude a refusé de répondre");
    return { response, costUsd: cost, costEur, callId, redactions, provider: "anthropic" };
  } finally {
    // Déjà libérée avec le coût réel ; ceci couvre une erreur survenue avant l'écriture du journal.
    await releaseAiReservation(pool, reservation.id);
  }
}

/** Un modèle local (lot 18) : rien n'est facturé, rien ne se réserve ; le masquage et le journal restent. */
async function callOllama(
  pool: Pool,
  deps: AiDeps,
  request: AiRequest,
  target: Target,
  providers: readonly ProviderSettings[],
): Promise<AiResult> {
  const now = deps.now?.() ?? new Date();
  const baseUrl = providers.find((p) => p.id === "ollama")?.baseUrl;
  if (!baseUrl) throw new AiUnavailableError("no_key", "adresse d'Ollama absente (Réglages › IA)");
  const { messages, redactions } = redactMessages(request.messages);
  const client = deps.ollamaClient ?? createOllamaClient({ baseUrl, fetch: deps.fetch });
  const started = Date.now();
  let response: MessagesResponse;
  try {
    response = await client.messages(
      {
        model: target.model,
        max_tokens: request.maxTokens,
        system: request.system,
        messages,
        ...(request.tools?.length ? { tools: request.tools } : {}),
        ...(request.jsonSchema ? { output_config: { format: { type: "json_schema" as const, schema: request.jsonSchema } } } : {}),
      },
      request.signal,
    );
  } catch (error) {
    const apiError = error instanceof ProviderApiError ? error : null;
    await record(pool, {
      at: now,
      request,
      provider: "ollama",
      model: target.model,
      status: "error",
      usage: null,
      durationMs: Date.now() - started,
      requestId: null,
      error: apiError?.message ?? "appel interrompu",
      redactions,
      reservationId: null,
    });
    throw new AiCallError(apiError?.message ?? "appel à Ollama interrompu", !request.signal?.aborted);
  }
  const usage = {
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cost: 0,
    costEur: 0,
  };
  const callId = await record(pool, {
    at: now,
    request,
    provider: "ollama",
    model: response.model || target.model,
    status: "ok",
    usage,
    durationMs: Date.now() - started,
    requestId: null,
    error: null,
    redactions,
    reservationId: null,
  });
  return { response, costUsd: 0, costEur: 0, callId, redactions, provider: "ollama" };
}

/** Appel dont la réponse est un JSON validé par `parse` (schéma Zod du prompt). */
export async function callClaudeJson<T>(
  pool: Pool,
  deps: AiDeps,
  request: AiRequest & { jsonSchema: Record<string, unknown> },
  parse: (value: unknown) => T,
): Promise<AiResult & { value: T }> {
  const result = await callClaude(pool, deps, request);
  if (result.response.stop_reason === "max_tokens") throw new AiCallError("réponse de Claude coupée (trop longue)");
  let raw: unknown;
  try {
    raw = JSON.parse(responseText(result.response));
  } catch {
    throw new AiCallError("réponse de Claude illisible (JSON attendu)");
  }
  try {
    return { ...result, value: parse(raw) };
  } catch (error) {
    if (error instanceof ZodError) throw new AiCallError("réponse de Claude hors du format attendu");
    throw error;
  }
}

/** Dépense du mois civil en cours, en dollars US (le plafond, lui, se compte en euros : src/ai/budget.ts). */
export async function spentThisMonth(pool: Pool, now = new Date()): Promise<number> {
  const row = (
    await pool.query<{ spent: string }>(`SELECT coalesce(sum(cost_usd), 0)::text AS spent FROM ai_calls WHERE at >= $1`, [monthStart(now)])
  ).rows[0]!;
  return Number(row.spent);
}

/** Masque les données sensibles dans tout ce que SYLAS envoie au nom de l'utilisateur. */
export function redactMessages(messages: ApiMessage[]): { messages: ApiMessage[]; redactions: number } {
  let redactions = 0;
  const clean = (text: string) => {
    const result = redactSensitive(text);
    redactions += totalRedactions(result.counts);
    return result.text;
  };
  const out = messages.map((message): ApiMessage => {
    if (message.role !== "user") return message;
    if (typeof message.content === "string") return { role: "user", content: clean(message.content) };
    return {
      role: "user",
      content: message.content.map((block): ContentBlock => {
        if (block.type === "text" && typeof block.text === "string") return { ...block, text: clean(block.text) } as ContentBlock;
        if (block.type === "tool_result" && typeof block.content === "string")
          return { ...block, content: clean(block.content) } as ContentBlock;
        return block;
      }),
    };
  });
  return { messages: out, redactions };
}

type RecordInput = {
  /** Instant de l'appel, celui qui a servi au contrôle du plafond (même horloge, même mois). */
  at: Date;
  request: AiRequest;
  provider: ProviderId;
  model: string;
  status: "ok" | "refused" | "error";
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cost: number;
    costEur: number;
  } | null;
  durationMs: number;
  requestId: string | null;
  error: string | null;
  redactions: number;
  /** Réservation remplacée par ce coût réel, dans la même transaction (aucun instant où l'appel ne compte pas). Aucune pour un modèle local. */
  reservationId: string | null;
};

async function record(pool: Pool, input: RecordInput): Promise<string> {
  return withTransaction(pool, async (client) => {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO ai_calls (purpose, model, status, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
                               cost_usd, duration_ms, request_id, error, item_id, actor, at, cost_eur, provider)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id::text`,
        [
          input.request.purpose,
          input.model,
          input.status,
          input.usage?.inputTokens ?? 0,
          input.usage?.outputTokens ?? 0,
          input.usage?.cacheReadTokens ?? 0,
          input.usage?.cacheWriteTokens ?? 0,
          input.usage?.cost ?? 0,
          Math.max(0, Math.round(input.durationMs)),
          input.requestId?.slice(0, 100) ?? null,
          input.error?.slice(0, 300) ?? null,
          input.request.itemId ?? null,
          input.request.actor,
          input.at,
          input.usage?.costEur ?? 0,
          input.provider,
        ],
      )
    ).rows[0]!.id;
    if (input.reservationId) await releaseAiReservation(client, input.reservationId);
    await audit(client, {
      actor: input.request.actor,
      action: "ai.called",
      target: input.request.itemId ?? null,
      details: {
        purpose: input.request.purpose,
        provider: input.provider,
        model: input.model,
        status: input.status,
        inputTokens: input.usage?.inputTokens ?? 0,
        outputTokens: input.usage?.outputTokens ?? 0,
        costUsd: input.usage?.cost ?? 0,
        // Nombre de données masquées avant l'envoi (jamais les données elles-mêmes).
        redactions: input.redactions,
      },
    });
    return id;
  });
}
