import { z } from "zod";
import { withTransaction, type Pool, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { AppError } from "../lib/errors";
import { emitEvent } from "../lib/events/events";
import { nearestConsentExpiry } from "../domains/finances/sync";
import { actualBaseUrl, inspectActualServer, type ActualServerBudget } from "./actual/server";
import { getConnector, readSecrets, requestSync, saveConnector, setConnectorEnabled, writeSecrets } from "./store";

/**
 * Branchement d'Actual Budget depuis Réglages › Finances (ADR 0026).
 *
 * Comme pour les autres comptes, SYLAS ESSAIE le mot de passe (API HTTP du
 * serveur d'Actual, src/connectors/actual/server.ts) avant d'enregistrer quoi
 * que ce soit ; il est ensuite chiffré en base et jamais renvoyé à l'écran.
 * Chaque budget suivi devient un connecteur, avec le contexte de son entité.
 */
export const ACTUAL_DEFAULT_SERVER = "http://actual:5006";
/** Version de l'API d'Actual de SYLAS (package.json ; tests/unit/deploy-images.test.ts la vérifie). */
export const ACTUAL_API_VERSION = "26.12.0";

const contextIdSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
type Meta = { ipAddress?: string | null; userAgent?: string | null };
type FetchOption = { fetch?: typeof fetch };

export const actualInspectSchema = z.object({
  serverUrl: z.url().max(300).default(ACTUAL_DEFAULT_SERVER),
  password: z.string().min(1).max(500),
});

export type ActualBudgetChoice = ActualServerBudget & {
  /** Connecteur qui suit déjà ce budget, et son contexte. */
  connectorId: string | null;
  contextId: string | null;
};

/** Essaie le mot de passe, rend la version d'Actual et ses budgets (suivis ou non). */
export async function inspectActual(
  db: Queryable,
  input: z.input<typeof actualInspectSchema>,
  options: FetchOption = {},
): Promise<{ version: string | null; apiVersion: string; budgets: ActualBudgetChoice[] }> {
  const data = actualInspectSchema.parse(input);
  const info = await inspectActualServer({ serverUrl: data.serverUrl, password: data.password }, { fetch: options.fetch });
  const followed = await followedBudgets(db);
  return {
    version: info.version,
    apiVersion: ACTUAL_API_VERSION,
    budgets: info.budgets.map((b) => {
      const known = followed.find((f) => f.syncId === b.syncId);
      return { ...b, connectorId: known?.connectorId ?? null, contextId: known?.contextId ?? null };
    }),
  };
}

/** Budgets déjà suivis (un connecteur actual-budget chacun). */
export async function followedBudgets(
  db: Queryable,
): Promise<{ connectorId: string; syncId: string; name: string; contextId: string | null }[]> {
  const rows = (
    await db.query<{ id: string; context_id: string | null; config: { syncId?: string; budgetName?: string } }>(
      `SELECT id, context_id, config FROM connectors WHERE kind = 'actual-budget' ORDER BY id`,
    )
  ).rows;
  return rows.map((r) => ({
    connectorId: r.id,
    syncId: r.config.syncId ?? "",
    name: r.config.budgetName ?? r.id,
    contextId: r.context_id,
  }));
}

export const actualFollowSchema = z.object({
  serverUrl: z.url().max(300).default(ACTUAL_DEFAULT_SERVER),
  /** Adresse d'Actual dans le navigateur (https://<domaine>:8020), pour les liens. */
  publicUrl: z.url().max(300).nullish(),
  password: z.string().min(1).max(500),
  budgets: z
    .array(
      z.object({
        syncId: z.string().min(1).max(100),
        contextId: contextIdSchema.nullable(),
        encryptionPassword: z.string().max(500).nullish(),
      }),
    )
    .min(1)
    .max(10),
});

/** Identifiant du connecteur d'un budget : stable, lisible, unique. */
export function actualConnectorId(syncId: string): string {
  const compact = syncId.toLowerCase().replace(/[^a-z0-9]/g, "");
  return `actual-${compact.slice(0, 12) || "budget"}`;
}

/** Suit un ou plusieurs budgets d'Actual : un connecteur chacun, avec le contexte de son entité. */
export async function followActualBudgets(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof actualFollowSchema>,
  actor: Actor,
  meta: Meta = {},
  options: FetchOption = {},
): Promise<{ followed: string[] }> {
  const data = actualFollowSchema.parse(input);
  const serverUrl = actualBaseUrl(data.serverUrl);
  const info = await inspectActualServer({ serverUrl, password: data.password }, { fetch: options.fetch });
  const followed: string[] = [];
  await withTransaction(pool, async (client) => {
    for (const choice of data.budgets) {
      const budget = info.budgets.find((b) => b.syncId === choice.syncId);
      if (!budget) throw new AppError("NOT_FOUND", "ce budget n'existe pas (plus) dans Actual");
      if (budget.encrypted && !choice.encryptionPassword) {
        throw new AppError("INVALID_INPUT", `le budget « ${budget.name} » est chiffré : donne aussi son mot de passe de chiffrement`);
      }
      if (choice.contextId) {
        const context = await client.query(`SELECT 1 FROM contexts WHERE id = $1`, [choice.contextId]);
        if (!context.rowCount) throw new AppError("INVALID_INPUT", "contexte inconnu");
      }
      const id = actualConnectorId(budget.syncId);
      const existing = await getConnector(client, id);
      if (existing && (existing.config as { syncId?: string }).syncId !== budget.syncId) {
        throw new AppError("CONFLICT", "deux budgets d'Actual auraient le même identifiant dans SYLAS");
      }
      await saveConnector(client, keyring, {
        id,
        kind: "actual-budget",
        label: `Actual · ${budget.name}`.slice(0, 120),
        contextId: choice.contextId,
        config: { serverUrl, publicUrl: data.publicUrl ?? null, syncId: budget.syncId, budgetName: budget.name },
        secrets: { password: data.password, encryptionPassword: budget.encrypted ? (choice.encryptionPassword ?? null) : null },
        syncIntervalMinutes: 15,
      });
      await client.query(
        `UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0, cursor = NULL WHERE id = $1`,
        [id],
      );
      await client.query(`INSERT INTO finance_budgets (connector_id) VALUES ($1) ON CONFLICT (connector_id) DO NOTHING`, [id]);
      await setConnectorEnabled(client, id, true, actor);
      await requestSync(client, id, actor);
      await audit(client, { actor, action: "finances.budget_followed", target: id, details: { encrypted: budget.encrypted }, ...meta });
      followed.push(id);
    }
  });
  return { followed };
}

export const actualPasswordSchema = z.object({ password: z.string().min(1).max(500) });

/**
 * Nouveau mot de passe du serveur d'Actual (changé dans Actual) : essayé, puis
 * recopié dans chaque budget suivi, qui repart.
 */
export async function updateActualPassword(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof actualPasswordSchema>,
  actor: Actor,
  meta: Meta = {},
  options: FetchOption = {},
): Promise<{ updated: number }> {
  const data = actualPasswordSchema.parse(input);
  const connectors = (
    await pool.query<{ id: string; config: { serverUrl: string } }>(
      `SELECT id, config FROM connectors WHERE kind = 'actual-budget' ORDER BY id`,
    )
  ).rows;
  if (!connectors.length) throw new AppError("NOT_FOUND", "aucun budget d'Actual n'est suivi");
  await inspectActualServer({ serverUrl: connectors[0]!.config.serverUrl, password: data.password }, { fetch: options.fetch });
  await withTransaction(pool, async (client) => {
    for (const connector of connectors) {
      const secrets = (await readSecrets(client, keyring, connector.id)) as { encryptionPassword?: string | null };
      await writeSecrets(client, keyring, connector.id, {
        password: data.password,
        encryptionPassword: secrets.encryptionPassword ?? null,
      });
      await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [
        connector.id,
      ]);
      await requestSync(client, connector.id, actor);
    }
    await audit(client, {
      actor,
      action: "finances.password_updated",
      target: "actual-budget",
      details: { budgets: connectors.length },
      ...meta,
    });
  });
  return { updated: connectors.length };
}

export const budgetContextSchema = z.object({ contextId: contextIdSchema.nullable() });

/** Change l'entité (contexte) d'un budget suivi ; ses transactions la suivent. */
export async function setBudgetContext(
  db: Queryable,
  connectorId: string,
  input: z.input<typeof budgetContextSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const data = budgetContextSchema.parse(input);
  await withTransaction(db, async (client) => {
    const connector = await getConnector(client, connectorId);
    if (!connector || connector.kind !== "actual-budget") throw new AppError("NOT_FOUND", "budget introuvable");
    if (data.contextId) {
      const context = await client.query(`SELECT 1 FROM contexts WHERE id = $1`, [data.contextId]);
      if (!context.rowCount) throw new AppError("INVALID_INPUT", "contexte inconnu");
    }
    await client.query(`UPDATE connectors SET context_id = $2 WHERE id = $1`, [connectorId, data.contextId]);
    const items = await client.query<{ item_id: string }>(
      `UPDATE items i SET context_id = $2
         FROM finance_transactions t
        WHERE t.item_id = i.id AND t.connector_id = $1 AND i.context_id IS DISTINCT FROM $2
       RETURNING i.id AS item_id`,
      [connectorId, data.contextId],
    );
    for (const row of items.rows) {
      await emitEvent(client, { type: "item.updated", actor, itemId: row.item_id, payload: { fields: ["context"] } });
    }
    await audit(client, { actor, action: "finances.budget_updated", target: connectorId, details: { context: data.contextId }, ...meta });
  });
}

export const accountConsentSchema = z.object({
  consentGivenOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  consentDays: z.number().int().min(1).max(730).default(90),
});

/**
 * Date du consentement donné à la banque pour un compte relié (Actual ne la
 * donne pas) : SYLAS prévient avant la fin, et le centre des connecteurs
 * l'affiche tout de suite.
 */
export async function setAccountConsent(
  db: Queryable,
  connectorId: string,
  remoteId: string,
  input: z.input<typeof accountConsentSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const data = accountConsentSchema.parse(input);
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE finance_accounts SET consent_given_on = $3, consent_days = $4, consent_reminded_for = NULL
        WHERE connector_id = $1 AND remote_id = $2`,
      [connectorId, remoteId, data.consentGivenOn, data.consentDays],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "compte introuvable");
    await client.query(`UPDATE connectors SET consent_expires_at = $2 WHERE id = $1`, [
      connectorId,
      await nearestConsentExpiry(client, connectorId),
    ]);
    await audit(client, { actor, action: "finances.consent_updated", target: connectorId, details: { days: data.consentDays }, ...meta });
  });
}
