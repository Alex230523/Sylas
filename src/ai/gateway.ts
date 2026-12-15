import { ZodError } from "zod";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { anthropicSettings, type EnvSource } from "../lib/env";
import { notify } from "../lib/notifications/notifications";
import { localDate } from "../lib/time";
import {
  ClaudeApiError,
  createClaudeClient,
  responseText,
  type ApiMessage,
  type ClaudeClient,
  type ContentBlock,
  type MessagesResponse,
  type TextBlock,
  type ToolDefinition,
} from "./claude";
import { releaseAiReservation, reserveAiBudget, usdToEur } from "./budget";
import { costUsd, estimateTokens, PURPOSES, thinkingFor, worstCaseCostUsd, type Purpose } from "./models";
import { loadPriceGrid } from "./prices";
import { redactSensitive, totalRedactions } from "./redact";
import { monthStart, resolveApiKey } from "./settings";

/**
 * Passerelle unique vers Claude (ADR 0017). TOUT appel à l'IA passe par ici :
 *
 * 1. clé : celle du serveur ou celle de Réglages › IA, sinon AiUnavailableError ;
 * 2. plafond mensuel en euros (ADR 0044) : le coût maximal de l'appel est
 *    RÉSERVÉ sous verrou avant l'appel (src/ai/budget.ts), sinon
 *    AiUnavailableError (et une notification, une fois par mois) ; la
 *    réservation est remplacée par le coût réel dans la même transaction ;
 * 3. masquage : IBAN, cartes, numéros nationaux… retirés de tout ce qu'envoie
 *    l'utilisateur (src/ai/redact.ts), quel que soit le module appelant ;
 * 4. appel avec le modèle, l'effort et la réflexion fixés par l'USAGE (models.ts) ;
 * 5. journal : une ligne dans ai_calls (jetons, coût, durée) et une dans l'audit
 *    (auteur, usage, modèle), JAMAIS le contenu échangé.
 *
 * La passerelle prend un Pool, pas une transaction : un appel à Claude prend
 * quelques secondes, il ne doit jamais retenir une transaction ouverte.
 */
export type AiDeps = {
  keyring: Keyring;
  env?: EnvSource;
  /** Client à utiliser (les tests passent un faux) ; sinon créé avec la clé résolue. */
  client?: ClaudeClient;
  fetch?: typeof fetch;
  now?: () => Date;
};

/** L'IA ne peut pas être appelée : pas de clé, ou plafond du mois atteint. */
export class AiUnavailableError extends Error {
  constructor(
    readonly reason: "no_key" | "budget",
    message: string,
  ) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

/** L'appel a eu lieu mais sa réponse est inutilisable (refus, JSON invalide, réponse coupée, erreur d'API). */
export class AiCallError extends Error {
  constructor(message: string) {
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
};

export type AiResult = { response: MessagesResponse; costUsd: number; costEur: number; callId: string; redactions: number };

const CACHEABLE_SYSTEM_CHARS = 1200;

export async function callClaude(pool: Pool, deps: AiDeps, request: AiRequest): Promise<AiResult> {
  const now = deps.now?.() ?? new Date();
  const env = deps.env ?? process.env;
  const { model, effort } = PURPOSES[request.purpose];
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
    return await sendToClaude(pool, deps, request, { apiKey, model, effort, system, messages, redactions, prices, reservation, now });
  } finally {
    // Déjà libérée avec le coût réel ; ceci couvre une erreur survenue avant l'écriture du journal.
    await releaseAiReservation(pool, reservation.id);
  }
}

type Prepared = {
  apiKey: string;
  model: (typeof PURPOSES)[Purpose]["model"];
  effort: (typeof PURPOSES)[Purpose]["effort"];
  system: TextBlock[];
  messages: ApiMessage[];
  redactions: number;
  prices: Awaited<ReturnType<typeof loadPriceGrid>>;
  reservation: NonNullable<Awaited<ReturnType<typeof reserveAiBudget>>>;
  now: Date;
};

async function sendToClaude(pool: Pool, deps: AiDeps, request: AiRequest, prepared: Prepared): Promise<AiResult> {
  const { apiKey, model, effort, system, messages, redactions, prices, reservation, now } = prepared;
  const env = deps.env ?? process.env;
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
        thinking: thinkingFor(model),
        output_config: {
          effort,
          ...(request.jsonSchema ? { format: { type: "json_schema" as const, schema: request.jsonSchema } } : {}),
        },
      },
      request.signal,
    );
  } catch (error) {
    const apiError = error instanceof ClaudeApiError ? error : null;
    await record(pool, {
      at: now,
      request,
      model,
      status: "error",
      usage: null,
      durationMs: Date.now() - started,
      requestId: apiError?.requestId ?? null,
      error: apiError?.message ?? "appel interrompu",
      redactions,
      reservationId: reservation.id,
    });
    throw new AiCallError(apiError?.message ?? "appel à Claude interrompu");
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
  if (refused) throw new AiCallError("Claude a refusé de répondre");
  return { response, costUsd: cost, costEur, callId, redactions };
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
  /** Réservation remplacée par ce coût réel, dans la même transaction (aucun instant où l'appel ne compte pas). */
  reservationId: string;
};

async function record(pool: Pool, input: RecordInput): Promise<string> {
  return withTransaction(pool, async (client) => {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO ai_calls (purpose, model, status, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
                               cost_usd, duration_ms, request_id, error, item_id, actor, at, cost_eur)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id::text`,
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
        ],
      )
    ).rows[0]!.id;
    await releaseAiReservation(client, input.reservationId);
    await audit(client, {
      actor: input.request.actor,
      action: "ai.called",
      target: input.request.itemId ?? null,
      details: {
        purpose: input.request.purpose,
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
