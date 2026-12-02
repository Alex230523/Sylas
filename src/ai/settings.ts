import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../lib/crypto/field-encryption";
import { anthropicSettings, type EnvSource } from "../lib/env";
import { addDays, localDate, zonedTimeToInstant } from "../lib/time";
import { purposeLabel } from "./models";

/**
 * Réglages de l'IA (Réglages › IA) : clé API Anthropic, plafond mensuel,
 * lieu de la météo ; et lecture de l'usage du mois.
 *
 * La clé saisie dans SYLAS est chiffrée (contexte « ai:anthropic-key »). Une
 * clé fixée sur le serveur (ANTHROPIC_API_KEY ou ANTHROPIC_API_KEY_FILE) passe
 * devant et ne peut pas être modifiée depuis l'interface.
 */
export const AI_KEY_CONTEXT = "ai:anthropic-key";

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export type AiSettings = {
  keySource: "server" | "sylas" | null;
  keyHint: string | null;
  monthlyBudgetUsd: number;
  weather: { label: string; latitude: number; longitude: number };
  updatedAt: Date;
};

type Row = {
  api_key_encrypted: string | null;
  api_key_hint: string | null;
  monthly_budget_usd: string;
  weather_label: string;
  weather_latitude: string;
  weather_longitude: string;
  updated_at: Date;
};

async function readRow(db: Queryable): Promise<Row> {
  const row = (
    await db.query<Row>(
      `SELECT api_key_encrypted, api_key_hint, monthly_budget_usd, weather_label, weather_latitude, weather_longitude, updated_at
         FROM ai_settings WHERE id`,
    )
  ).rows[0];
  if (!row) throw new AppError("UNAVAILABLE", "réglages de l'IA absents (migration 0010 non appliquée)");
  return row;
}

export async function getAiSettings(db: Queryable, env: EnvSource = process.env): Promise<AiSettings> {
  const row = await readRow(db);
  const serverKey = anthropicSettings(env).apiKey;
  return {
    keySource: serverKey ? "server" : row.api_key_encrypted ? "sylas" : null,
    keyHint: serverKey ? serverKey.slice(-4) : row.api_key_hint,
    monthlyBudgetUsd: Number(row.monthly_budget_usd),
    weather: { label: row.weather_label, latitude: Number(row.weather_latitude), longitude: Number(row.weather_longitude) },
    updatedAt: row.updated_at,
  };
}

/** Clé à utiliser pour appeler Claude, ou `null` si aucune n'est configurée. */
export async function resolveApiKey(db: Queryable, keyring: Keyring, env: EnvSource = process.env): Promise<string | null> {
  const serverKey = anthropicSettings(env).apiKey;
  if (serverKey) return serverKey;
  const row = await readRow(db);
  return row.api_key_encrypted ? decryptField(keyring, row.api_key_encrypted, AI_KEY_CONTEXT) : null;
}

export const apiKeySchema = z
  .string()
  .trim()
  .min(20, "clé trop courte")
  .max(300)
  .regex(/^sk-ant-[A-Za-z0-9_-]+$/, "une clé API Anthropic commence par sk-ant-");

/** Enregistre (ou retire avec `null`) la clé saisie dans SYLAS. */
export async function setApiKey(db: Queryable, keyring: Keyring, key: string | null, actor: Actor, meta: Meta = {}): Promise<void> {
  const value = key === null ? null : apiKeySchema.parse(key);
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE ai_settings SET api_key_encrypted = $1, api_key_hint = $2 WHERE id`, [
      value ? encryptField(keyring, value, AI_KEY_CONTEXT) : null,
      value ? value.slice(-4) : null,
    ]);
    // Jamais la clé ni son indice dans l'audit : seulement ce qui s'est passé.
    await audit(client, { actor, action: "ai.key_updated", details: { action: value ? "set" : "removed" }, ...meta });
  });
}

export const aiSettingsPatchSchema = z
  .object({
    monthlyBudgetUsd: z.coerce.number().min(0).max(1000).multipleOf(0.01).optional(),
    weather: z
      .object({
        label: z.string().trim().min(1).max(80),
        latitude: z.coerce.number().min(-90).max(90),
        longitude: z.coerce.number().min(-180).max(180),
      })
      .optional(),
  })
  .refine((patch) => patch.monthlyBudgetUsd !== undefined || patch.weather !== undefined, "rien à modifier");

export async function updateAiSettings(
  db: Queryable,
  patch: z.input<typeof aiSettingsPatchSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const data = aiSettingsPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    await client.query(
      `UPDATE ai_settings SET
         monthly_budget_usd = coalesce($1::numeric, monthly_budget_usd),
         weather_label = coalesce($2, weather_label),
         weather_latitude = coalesce($3::numeric, weather_latitude),
         weather_longitude = coalesce($4::numeric, weather_longitude)
       WHERE id`,
      [data.monthlyBudgetUsd ?? null, data.weather?.label ?? null, data.weather?.latitude ?? null, data.weather?.longitude ?? null],
    );
    await audit(client, {
      actor,
      action: "ai.settings_updated",
      details: { monthlyBudgetUsd: data.monthlyBudgetUsd ?? null, weather: data.weather ? data.weather.label : null },
      ...meta,
    });
  });
}

/** Début du mois civil en cours, à l'heure de Bruxelles (le budget repart à zéro le 1er). */
export function monthStart(now = new Date()): Date {
  return zonedTimeToInstant(`${localDate(now).slice(0, 7)}-01`);
}

/** Premier jour du mois suivant (fin de la période du budget). */
export function nextMonthStart(now = new Date()): Date {
  const first = `${localDate(now).slice(0, 7)}-01`;
  return zonedTimeToInstant(`${addDays(first, 32).slice(0, 7)}-01`);
}

export type MonthUsage = {
  spentUsd: number;
  calls: number;
  byPurpose: { purpose: string; label: string; calls: number; costUsd: number }[];
};

export async function monthUsage(db: Queryable, now = new Date()): Promise<MonthUsage> {
  const rows = (
    await db.query<{ purpose: string; calls: number; cost: string }>(
      `SELECT purpose, count(*)::int AS calls, coalesce(sum(cost_usd), 0)::text AS cost
         FROM ai_calls WHERE at >= $1 AND at < $2 AND status IN ('ok', 'refused', 'error')
        GROUP BY purpose ORDER BY sum(cost_usd) DESC`,
      [monthStart(now), nextMonthStart(now)],
    )
  ).rows;
  const byPurpose = rows.map((r) => ({ purpose: r.purpose, label: purposeLabel(r.purpose), calls: r.calls, costUsd: Number(r.cost) }));
  return {
    spentUsd: Math.round(byPurpose.reduce((sum, p) => sum + p.costUsd, 0) * 1e6) / 1e6,
    calls: byPurpose.reduce((sum, p) => sum + p.calls, 0),
    byPurpose,
  };
}

export type AiCallRow = {
  id: string;
  at: Date;
  purpose: string;
  model: string;
  status: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: string;
  duration_ms: number;
  error: string | null;
};

export async function recentAiCalls(db: Queryable, limit = 20): Promise<AiCallRow[]> {
  return (
    await db.query<AiCallRow>(
      `SELECT id::text, at, purpose, model, status, input_tokens, output_tokens, cost_usd::text, duration_ms, error
         FROM ai_calls ORDER BY ai_calls.id DESC LIMIT $1`,
      [Math.min(Math.max(limit, 1), 100)],
    )
  ).rows;
}
