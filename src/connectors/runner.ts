import type { Pool } from "../lib/db";
import type { Logger } from "../lib/logger";
import type { Keyring } from "../lib/crypto/field-encryption";
import { emitEvent } from "../lib/events/events";
import { upsertExternalItem } from "../lib/items/items";
import { readSecrets, writeSecrets, type ConnectorRow } from "./store";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Exécute UNE synchronisation d'un connecteur, de bout en bout :
 *
 * 1. verrou consultatif : jamais deux synchronisations du même connecteur ;
 * 2. ligne « en cours » dans connector_runs (visible tout de suite) ;
 * 3. déchiffrement et validation des réglages et secrets ;
 * 4. synchronisation dans UNE transaction : éléments, curseur et état sont
 *    enregistrés ensemble, ou pas du tout (rien d'à moitié importé) ;
 * 5. état du connecteur, événement du journal et fin de la ligne de suivi.
 *
 * Une erreur n'est jamais remontée telle quelle au reste du worker : elle est
 * enregistrée (message court, sans secret) et la sonde « connecteurs » de la
 * santé du système alertera après 3 échecs d'affilée.
 */
export type RunOutcome =
  { status: "ok"; created: number; updated: number } | { status: "error"; error: string } | { status: "skipped"; reason: string };

const DEFAULT_TIMEOUT_MS = 5 * 60_000;

export async function runConnectorSync(
  pool: Pool,
  keyring: Keyring,
  connector: ConnectorRow,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- le runner accepte tout connecteur
  definition: ConnectorDefinition<any, any>,
  logger: Logger,
  trigger: "schedule" | "manual",
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<RunOutcome> {
  const log = logger.child({ connector: connector.id });
  const client = await pool.connect();
  const lockKey = `connector:${connector.id}`;
  let locked = false;
  try {
    locked = (await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [lockKey])).rows[0]!.ok;
    if (!locked) return { status: "skipped", reason: "synchronisation déjà en cours" };

    const runId = (
      await client.query<{ id: string }>(`INSERT INTO connector_runs (connector_id, trigger) VALUES ($1, $2) RETURNING id::text`, [
        connector.id,
        trigger,
      ])
    ).rows[0]!.id;
    const started = Date.now();
    const counts = { created: 0, updated: 0 };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(new Error("délai dépassé")), timeoutMs);

    try {
      const config = definition.configSchema.parse(connector.config);
      const secrets = definition.secretsSchema.parse(await readSecrets(client, keyring, connector.id));
      await client.query("BEGIN");
      const result = await definition.sync({
        connectorId: connector.id,
        config,
        secrets,
        cursor: connector.cursor,
        contextId: connector.context_id,
        client,
        logger: log,
        signal: abort.signal,
        keyring,
        saveSecrets: (next) => writeSecrets(pool, keyring, connector.id, definition.secretsSchema.parse(next)),
        upsertItem: async (input) => {
          const { item, outcome } = await upsertExternalItem(
            client,
            { ...input, contextId: input.contextId ?? connector.context_id, source: connector.id },
            `connector:${connector.id}`,
          );
          if (outcome === "created") counts.created++;
          if (outcome === "updated") counts.updated++;
          return item;
        },
      });
      counts.created += result.counts?.created ?? 0;
      counts.updated += result.counts?.updated ?? 0;
      await client.query(
        `UPDATE connectors SET
           cursor = $2, status = 'ok', last_sync_at = now(), last_success_at = now(), last_error = NULL,
           consecutive_failures = 0, sync_requested_at = CASE WHEN $5::boolean THEN now() ELSE NULL END,
           consent_expires_at = CASE WHEN $3::boolean THEN $4::timestamptz ELSE consent_expires_at END
         WHERE id = $1`,
        [
          connector.id,
          result.cursor === undefined ? connector.cursor : result.cursor,
          result.consentExpiresAt !== undefined,
          result.consentExpiresAt ?? null,
          result.continueSoon === true,
        ],
      );
      await client.query(
        `UPDATE connector_runs SET status = 'ok', finished_at = now(), items_created = $2, items_updated = $3 WHERE id = $1`,
        [runId, counts.created, counts.updated],
      );
      await emitEvent(client, {
        type: "connector.sync_succeeded",
        actor: `connector:${connector.id}`,
        payload: { connectorId: connector.id, created: counts.created, updated: counts.updated, durationMs: Date.now() - started },
      });
      await client.query("COMMIT");
      log.info("synchronisation réussie", counts);
      return { status: "ok", ...counts };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      const message = describe(error);
      const needsAuth = error instanceof ConnectorAuthError;
      const failures =
        (
          await client.query<{ consecutive_failures: number }>(
            `UPDATE connectors SET
             status = $2, last_sync_at = now(), last_error = $3,
             consecutive_failures = consecutive_failures + 1, sync_requested_at = NULL
           WHERE id = $1
           RETURNING consecutive_failures`,
            [connector.id, needsAuth ? "needs_auth" : "error", message],
          )
        ).rows[0]?.consecutive_failures ?? 1;
      await client.query(`UPDATE connector_runs SET status = 'error', finished_at = now(), error = $2 WHERE id = $1`, [runId, message]);
      await emitEvent(client, {
        type: "connector.sync_failed",
        actor: `connector:${connector.id}`,
        payload: { connectorId: connector.id, error: message, consecutiveFailures: failures },
      });
      log.warn("synchronisation en échec", { error: message, failures });
      return { status: "error", error: message };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    if (locked) await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, [lockKey]).catch(() => {});
    client.release();
  }
}

/** Message court et sans détail technique sensible, affiché dans le centre des connecteurs. */
function describe(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/\s+/g, " ").slice(0, 300) || "erreur inconnue";
}

/**
 * Envoie les changements locaux d'un connecteur à double sens (`push`),
 * sous le MÊME verrou que la synchronisation : jamais d'envoi et de lecture
 * simultanés pour un même compte. Une erreur d'identifiants fait passer le
 * connecteur « à réautoriser » ; les autres erreurs sont gérées par le module
 * (nouvel essai plus tard).
 */
export async function runConnectorPush(
  pool: Pool,
  keyring: Keyring,
  connector: ConnectorRow,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- le runner accepte tout connecteur
  definition: ConnectorDefinition<any, any>,
  logger: Logger,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ status: "ok"; pushed: number; conflicts: number } | { status: "skipped" | "error"; reason: string }> {
  if (!definition.push) return { status: "skipped", reason: "connecteur en lecture seule" };
  const log = logger.child({ connector: connector.id, step: "push" });
  const lockClient = await pool.connect();
  const lockKey = `connector:${connector.id}`;
  let locked = false;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(new Error("délai dépassé")), timeoutMs);
  try {
    locked = (await lockClient.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [lockKey])).rows[0]!.ok;
    if (!locked) return { status: "skipped", reason: "synchronisation déjà en cours" };
    const config = definition.configSchema.parse(connector.config);
    const secrets = definition.secretsSchema.parse(await readSecrets(pool, keyring, connector.id));
    const result = await definition.push({
      connectorId: connector.id,
      config,
      secrets,
      pool,
      logger: log,
      signal: abort.signal,
      keyring,
      saveSecrets: (next) => writeSecrets(pool, keyring, connector.id, definition.secretsSchema.parse(next)),
    });
    if (result.pushed || result.conflicts) log.info("changements envoyés", result);
    return { status: "ok", ...result };
  } catch (error) {
    const message = describe(error);
    if (error instanceof ConnectorAuthError) {
      await pool.query(`UPDATE connectors SET status = 'needs_auth', last_error = $2 WHERE id = $1`, [connector.id, message]);
    }
    log.warn("envoi en échec", { error: message });
    return { status: "error", reason: message };
  } finally {
    clearTimeout(timer);
    if (locked) await lockClient.query(`SELECT pg_advisory_unlock(hashtext($1))`, [lockKey]).catch(() => {});
    lockClient.release();
  }
}
