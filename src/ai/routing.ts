import { z } from "zod";
import { audit, type Actor } from "../lib/audit/audit";
import { withTransaction, type Queryable } from "../lib/db";
import { readSetting, type EnvSource } from "../lib/env";
import { AppError, ConfigError } from "../lib/errors";
import { emitEvent } from "../lib/events/events";
import { isPurpose, PURPOSES, type Purpose } from "./models";
import {
  DATA_CATEGORIES,
  defaultRoute,
  parseTarget,
  PROVIDER_IDS,
  type DataCategory,
  type ProviderId,
  type ProviderSettings,
  type Route,
  type Target,
} from "./policy";

/**
 * Fournisseurs et routes de l'IA en base (lot 18, ADR 0048) : qui est
 * activé, ce qu'il peut recevoir, et le modèle de chaque usage. Les règles
 * elles-mêmes sont dans `policy.ts`.
 */
type ProviderRow = { id: ProviderId; enabled: boolean; categories: DataCategory[]; base_url: string | null };

/**
 * L'adresse d'Ollama : celle du serveur (`SYLAS_OLLAMA_URL`) passe devant celle
 * de Réglages › IA. HTTP permis : Ollama tourne sur le réseau d'Alex.
 */
const OLLAMA_URL = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/;

export function ollamaUrlFrom(env: EnvSource, stored: string | null): string | null {
  const fromEnv = readSetting(env, "SYLAS_OLLAMA_URL");
  if (fromEnv !== undefined && !OLLAMA_URL.test(fromEnv))
    throw new ConfigError("SYLAS_OLLAMA_URL attendue sous la forme http://hôte:11434.");
  return fromEnv?.replace(/\/+$/, "") ?? stored;
}

export async function loadProviders(db: Queryable, env: EnvSource = process.env): Promise<ProviderSettings[]> {
  const rows = (await db.query<ProviderRow>(`SELECT id, enabled, categories, base_url FROM ai_providers ORDER BY id`)).rows;
  return rows.map((r) => ({
    id: r.id,
    enabled: r.enabled,
    categories: r.categories,
    baseUrl: r.id === "ollama" ? ollamaUrlFrom(env, r.base_url) : null,
  }));
}

type RouteRow = {
  purpose: string;
  provider: ProviderId;
  model: string;
  fallback_provider: ProviderId | null;
  fallback_model: string | null;
};
const toRoute = (r: RouteRow): Route => ({
  primary: { provider: r.provider, model: r.model },
  fallback: r.fallback_provider && r.fallback_model ? { provider: r.fallback_provider, model: r.fallback_model } : null,
});

/** La route d'un usage : celle de Réglages › IA, sinon son modèle Claude (comme avant le lot 18). */
export async function loadRoute(db: Queryable, purpose: Purpose): Promise<Route> {
  const row = (
    await db.query<RouteRow>(`SELECT purpose, provider, model, fallback_provider, fallback_model FROM ai_routes WHERE purpose = $1`, [
      purpose,
    ])
  ).rows[0];
  return row ? toRoute(row) : defaultRoute(purpose);
}

/** Toutes les routes, usage par usage, en marquant celles qui sont réglées. */
export async function listRoutes(db: Queryable): Promise<{ purpose: Purpose; route: Route; custom: boolean }[]> {
  const rows = (await db.query<RouteRow>(`SELECT purpose, provider, model, fallback_provider, fallback_model FROM ai_routes`)).rows;
  const custom = new Map(rows.filter((r) => isPurpose(r.purpose)).map((r) => [r.purpose, toRoute(r)]));
  return (Object.keys(PURPOSES) as Purpose[]).map((purpose) => ({
    purpose,
    route: custom.get(purpose) ?? defaultRoute(purpose),
    custom: custom.has(purpose),
  }));
}

// Même règle que les formulaires et le jeu de test : un modèle Claude connu, ou un nom de modèle Ollama.
const targetSchema = z
  .object({ provider: z.enum(PROVIDER_IDS), model: z.string().trim().min(1).max(100) })
  .refine((t) => parseTarget(`${t.provider}:${t.model}`) !== null, "modèle inconnu pour ce fournisseur");

export const providerInputSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  enabled: z.boolean(),
  categories: z.array(z.enum(DATA_CATEGORIES)).max(DATA_CATEGORIES.length),
  // Ollama tourne chez Alex : http permis, mais une adresse complète et rien d'autre.
  baseUrl: z.string().trim().max(200).regex(OLLAMA_URL, "adresse attendue : http://hôte:11434").nullable().default(null),
});

export async function saveProvider(db: Queryable, input: z.input<typeof providerInputSchema>, actor: Actor): Promise<void> {
  const data = providerInputSchema.parse(input);
  if (data.provider === "anthropic" && data.baseUrl) throw new AppError("INVALID_INPUT", "l'adresse de Claude ne se règle pas ici");
  await withTransaction(db, async (client) => {
    const categories = [...new Set(data.categories)].sort();
    await client.query(`UPDATE ai_providers SET enabled = $2, categories = $3, base_url = $4 WHERE id = $1`, [
      data.provider,
      data.enabled,
      categories,
      data.provider === "ollama" ? (data.baseUrl?.replace(/\/+$/, "") ?? null) : null,
    ]);
    await emitEvent(client, {
      type: "ai.provider_changed",
      actor,
      payload: { provider: data.provider, enabled: data.enabled, categories: categories.length },
    });
    await audit(client, { actor, action: "ai.provider_updated", target: data.provider, details: { enabled: data.enabled, categories } });
  });
}

export const routeInputSchema = z.object({
  purpose: z.string().refine(isPurpose, "usage inconnu"),
  /** `null` : revenir au modèle Claude de l'usage. */
  primary: targetSchema.nullable(),
  fallback: targetSchema.nullable().default(null),
});

export async function saveRoute(db: Queryable, input: z.input<typeof routeInputSchema>, actor: Actor): Promise<void> {
  const data = routeInputSchema.parse(input);
  if (!data.primary && data.fallback) throw new AppError("INVALID_INPUT", "un secours demande un modèle préféré");
  if (data.primary && data.fallback && data.primary.provider === data.fallback.provider && data.primary.model === data.fallback.model) {
    throw new AppError("INVALID_INPUT", "le secours doit être un autre modèle");
  }
  await withTransaction(db, async (client) => {
    if (!data.primary) {
      await client.query(`DELETE FROM ai_routes WHERE purpose = $1`, [data.purpose]);
    } else {
      const fallback: Target | null = data.fallback;
      await client.query(
        `INSERT INTO ai_routes (purpose, provider, model, fallback_provider, fallback_model) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (purpose) DO UPDATE SET provider = EXCLUDED.provider, model = EXCLUDED.model,
           fallback_provider = EXCLUDED.fallback_provider, fallback_model = EXCLUDED.fallback_model`,
        [data.purpose, data.primary.provider, data.primary.model, fallback?.provider ?? null, fallback?.model ?? null],
      );
    }
    await emitEvent(client, {
      type: "ai.route_changed",
      actor,
      payload: { purpose: data.purpose, routed: data.primary !== null, fallback: data.fallback !== null },
    });
    await audit(client, {
      actor,
      action: "ai.route_updated",
      target: data.purpose,
      details: { primary: data.primary, fallback: data.fallback },
    });
  });
}
