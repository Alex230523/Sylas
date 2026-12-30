import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../lib/crypto/field-encryption";
import { anthropicSettings, type EnvSource } from "../lib/env";
import { addDays, localDate, zonedTimeToInstant } from "../lib/time";
import { purposeLabel } from "./models";

/**
 * Réglages de l'IA (Réglages › IA) : clé API Anthropic, lieu de la météo ;
 * et lecture de l'usage du mois. Le plafond se règle en euros dans
 * Réglages › Budget depuis le lot 13 (src/ai/budget.ts) : la colonne
 * monthly_budget_usd reste en base mais n'est plus lue.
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
  weather: { label: string; latitude: number; longitude: number };
  /** Les papiers d'identité en PDF peuvent être lus par Claude (choix d'Alex du 30/12/2026, éteint par défaut). */
  readIdentityDocuments: boolean;
  updatedAt: Date;
};

type Row = {
  api_key_encrypted: string | null;
  api_key_hint: string | null;
  weather_label: string;
  weather_latitude: string;
  weather_longitude: string;
  read_identity_documents: boolean;
  updated_at: Date;
};

async function readRow(db: Queryable): Promise<Row> {
  const row = (
    await db.query<Row>(
      `SELECT api_key_encrypted, api_key_hint, weather_label, weather_latitude, weather_longitude, read_identity_documents, updated_at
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
    weather: { label: row.weather_label, latitude: Number(row.weather_latitude), longitude: Number(row.weather_longitude) },
    readIdentityDocuments: row.read_identity_documents,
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
    weather: z
      .object({
        label: z.string().trim().min(1).max(80),
        latitude: z.coerce.number().min(-90).max(90),
        longitude: z.coerce.number().min(-180).max(180),
      })
      .optional(),
    readIdentityDocuments: z.boolean().optional(),
  })
  .refine((patch) => patch.weather !== undefined || patch.readIdentityDocuments !== undefined, "rien à modifier");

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
         weather_label = coalesce($1, weather_label),
         weather_latitude = coalesce($2::numeric, weather_latitude),
         weather_longitude = coalesce($3::numeric, weather_longitude),
         read_identity_documents = coalesce($4::boolean, read_identity_documents)
       WHERE id`,
      [data.weather?.label ?? null, data.weather?.latitude ?? null, data.weather?.longitude ?? null, data.readIdentityDocuments ?? null],
    );
    await audit(client, {
      actor,
      action: "ai.settings_updated",
      details: {
        weather: data.weather ? data.weather.label : null,
        ...(data.readIdentityDocuments !== undefined ? { readIdentityDocuments: data.readIdentityDocuments } : {}),
      },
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
  spentEur: number;
  calls: number;
  byPurpose: { purpose: string; label: string; calls: number; costUsd: number; costEur: number }[];
};

export async function monthUsage(db: Queryable, now = new Date()): Promise<MonthUsage> {
  const rows = (
    await db.query<{ purpose: string; calls: number; cost: string; cost_eur: string }>(
      `SELECT purpose, count(*)::int AS calls, coalesce(sum(cost_usd), 0)::text AS cost, coalesce(sum(cost_eur), 0)::text AS cost_eur
         FROM ai_calls WHERE at >= $1 AND at < $2 AND status IN ('ok', 'refused', 'error')
        GROUP BY purpose ORDER BY sum(cost_eur) DESC, purpose`,
      [monthStart(now), nextMonthStart(now)],
    )
  ).rows;
  const byPurpose = rows.map((r) => ({
    purpose: r.purpose,
    label: purposeLabel(r.purpose),
    calls: r.calls,
    costUsd: Number(r.cost),
    costEur: Number(r.cost_eur),
  }));
  return {
    spentUsd: Math.round(byPurpose.reduce((sum, p) => sum + p.costUsd, 0) * 1e6) / 1e6,
    spentEur: Math.round(byPurpose.reduce((sum, p) => sum + p.costEur, 0) * 1e6) / 1e6,
    calls: byPurpose.reduce((sum, p) => sum + p.calls, 0),
    byPurpose,
  };
}

export type AiCallRow = {
  id: string;
  at: Date;
  purpose: string;
  model: string;
  /** Lot 18 : chez qui l'appel est parti. */
  provider: string;
  status: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: string;
  cost_eur: string;
  duration_ms: number;
  error: string | null;
};

export async function recentAiCalls(db: Queryable, limit = 20): Promise<AiCallRow[]> {
  return (
    await db.query<AiCallRow>(
      `SELECT id::text, at, purpose, model, provider, status, input_tokens, output_tokens, cost_usd::text, cost_eur::text, duration_ms, error
         FROM ai_calls ORDER BY ai_calls.id DESC LIMIT $1`,
      [Math.min(Math.max(limit, 1), 100)],
    )
  ).rows;
}
