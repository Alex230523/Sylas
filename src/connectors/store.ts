import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../lib/crypto/field-encryption";

/**
 * Accès à la table `connectors` : configuration, secrets chiffrés, état
 * affiché dans le centre des connecteurs, demandes de synchronisation.
 */
export type ConnectorRow = {
  id: string;
  kind: string;
  label: string;
  context_id: string | null;
  enabled: boolean;
  config: Record<string, unknown>;
  sync_interval_minutes: number;
  cursor: string | null;
  status: "never" | "ok" | "error" | "needs_auth";
  last_sync_at: Date | null;
  last_success_at: Date | null;
  last_error: string | null;
  consecutive_failures: number;
  consent_expires_at: Date | null;
  sync_requested_at: Date | null;
  has_secrets: boolean;
};

const COLUMNS = `id, kind, label, context_id, enabled, config, sync_interval_minutes, cursor, status, last_sync_at,
  last_success_at, last_error, consecutive_failures, consent_expires_at, sync_requested_at,
  (secrets_encrypted IS NOT NULL) AS has_secrets`;

/** Contexte de chiffrement : un secret chiffré pour un connecteur ne se déchiffre pas pour un autre. */
export function secretsContext(connectorId: string): string {
  return `connector:${connectorId}:secrets`;
}

export const connectorInputSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  kind: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  label: z.string().trim().min(1).max(80),
  contextId: z.string().nullish(),
  config: z.record(z.string(), z.unknown()).default({}),
  secrets: z.record(z.string(), z.unknown()).nullish(),
  syncIntervalMinutes: z.number().int().min(1).max(10_080).default(15),
});

/** Crée ou remplace la configuration d'un connecteur (les secrets sont chiffrés ici). */
export async function saveConnector(db: Queryable, keyring: Keyring, input: z.input<typeof connectorInputSchema>): Promise<ConnectorRow> {
  const data = connectorInputSchema.parse(input);
  const secrets = data.secrets ? encryptField(keyring, JSON.stringify(data.secrets), secretsContext(data.id)) : null;
  const result = await db.query<ConnectorRow>(
    `INSERT INTO connectors (id, kind, label, context_id, config, secrets_encrypted, sync_interval_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO UPDATE SET
       kind = EXCLUDED.kind, label = EXCLUDED.label, context_id = EXCLUDED.context_id, config = EXCLUDED.config,
       secrets_encrypted = coalesce(EXCLUDED.secrets_encrypted, connectors.secrets_encrypted),
       sync_interval_minutes = EXCLUDED.sync_interval_minutes
     RETURNING ${COLUMNS}`,
    [data.id, data.kind, data.label, data.contextId ?? null, JSON.stringify(data.config), secrets, data.syncIntervalMinutes],
  );
  return result.rows[0]!;
}

export async function readSecrets(db: Queryable, keyring: Keyring, connectorId: string): Promise<unknown> {
  const row = (
    await db.query<{ secrets_encrypted: string | null }>(`SELECT secrets_encrypted FROM connectors WHERE id = $1`, [connectorId])
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  if (!row.secrets_encrypted) return {};
  return JSON.parse(decryptField(keyring, row.secrets_encrypted, secretsContext(connectorId))) as unknown;
}

/** Remplace les secrets d'un connecteur (jeton OAuth renouvelé…), chiffrés avec leur contexte. */
export async function writeSecrets(db: Queryable, keyring: Keyring, connectorId: string, secrets: unknown): Promise<void> {
  const result = await db.query(`UPDATE connectors SET secrets_encrypted = $2 WHERE id = $1`, [
    connectorId,
    encryptField(keyring, JSON.stringify(secrets), secretsContext(connectorId)),
  ]);
  if (!result.rowCount) throw new AppError("NOT_FOUND");
}

export async function listConnectors(db: Queryable): Promise<ConnectorRow[]> {
  return (await db.query<ConnectorRow>(`SELECT ${COLUMNS} FROM connectors ORDER BY label`)).rows;
}

export async function getConnector(db: Queryable, id: string): Promise<ConnectorRow | undefined> {
  return (await db.query<ConnectorRow>(`SELECT ${COLUMNS} FROM connectors WHERE id = $1`, [id])).rows[0];
}

export async function setConnectorEnabled(db: Queryable, id: string, enabled: boolean, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE connectors SET enabled = $2 WHERE id = $1`, [id, enabled]);
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await audit(client, { actor, action: "connectors.toggled", target: id, details: { enabled } });
  });
}

/** « Synchroniser maintenant » : le worker la prend en charge dans la minute. */
export async function requestSync(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE connectors SET sync_requested_at = now() WHERE id = $1 AND enabled`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "connecteur introuvable ou coupé");
    await audit(client, { actor, action: "connectors.sync_requested", target: id });
  });
}

/** Connecteurs à synchroniser : demande manuelle en attente, ou intervalle écoulé. */
export async function dueConnectors(db: Queryable, now = new Date()): Promise<ConnectorRow[]> {
  const result = await db.query<ConnectorRow>(
    `SELECT ${COLUMNS} FROM connectors
      WHERE enabled
        AND (sync_requested_at IS NOT NULL
             OR last_sync_at IS NULL
             OR last_sync_at <= $1::timestamptz - make_interval(mins => sync_interval_minutes))
      ORDER BY sync_requested_at NULLS LAST, last_sync_at NULLS FIRST`,
    [now],
  );
  return result.rows;
}

export type ConnectorRun = {
  id: string;
  connector_id: string;
  trigger: "schedule" | "manual";
  started_at: Date;
  finished_at: Date | null;
  status: "running" | "ok" | "error";
  items_created: number;
  items_updated: number;
  error: string | null;
};

export async function listRuns(db: Queryable, connectorId: string, limit = 10): Promise<ConnectorRun[]> {
  return (
    await db.query<ConnectorRun>(
      `SELECT id::text, connector_id, trigger, started_at, finished_at, status, items_created, items_updated, error
         FROM connector_runs WHERE connector_id = $1 ORDER BY started_at DESC LIMIT $2`,
      [connectorId, limit],
    )
  ).rows;
}
