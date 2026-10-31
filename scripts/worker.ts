/**
 * npm run worker — le worker de SYLAS (conteneur `worker` sur le NAS).
 *
 * Tâches de fond du lot 0 :
 * - battement de cœur toutes les 30 s (le cockpit et Uptime Kuma voient s'il est vivant) ;
 * - santé du système toutes les 5 min : base, disque, sauvegarde, test de
 *   restauration, connecteurs → alerte aux changements d'état ;
 * - connecteurs : synchronise ceux qui sont dus, chaque minute ;
 * - notifications push : lit le journal d'événements (réveillé par LISTEN/NOTIFY)
 *   et pousse les alertes « warning » et « critical » vers l'iPhone ;
 * - ménage quotidien : vieilles notifications lues et suivis de synchronisation.
 *
 * Arrêt propre sur SIGTERM (docker compose stop) : les tâches en cours finissent.
 */
import os from "node:os";
import { createPool } from "../src/lib/db";
import { databaseUrl, encryptionKeyring, healthThresholds, logLevel, vapidConfig } from "../src/lib/env";
import { createLogger } from "../src/lib/logger";
import { createScheduler, type Job } from "../src/lib/jobs/scheduler";
import { drainEvents } from "../src/lib/events/consume";
import { listenForEvents } from "../src/lib/events/listen";
import { pushNotificationIfNeeded, webPushSender } from "../src/lib/notifications/push";
import { checkBackup, checkConnectors, checkDatabase, checkDisk, checkRestoreTest, recordChecks } from "../src/lib/system/health";
import { dueConnectors } from "../src/connectors/store";
import { findDefinition } from "../src/connectors/registry";
import { runConnectorSync } from "../src/connectors/runner";

const logger = createLogger(logLevel(), { process: "worker" });
const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-worker", max: 5 });
const keyring = encryptionKeyring();
const thresholds = healthThresholds();
const vapid = vapidConfig();
const sendPush = vapid ? webPushSender(vapid) : null;
const workerName = `worker@${os.hostname()}`;
const startedAt = new Date();
// Version affichée dans le cockpit : fixée à la construction de l'image Docker (SYLAS_VERSION).
const version = process.env.SYLAS_VERSION ?? process.env.npm_package_version ?? null;

if (!sendPush) logger.warn("notifications push désactivées : clés VAPID absentes");

const jobs: Job[] = [
  {
    name: "heartbeat",
    everyMs: 30_000,
    run: async () => {
      await pool.query(
        `INSERT INTO worker_heartbeats (worker, started_at, beat_at, version) VALUES ($1, $2, now(), $3)
         ON CONFLICT (worker) DO UPDATE SET beat_at = now(), started_at = EXCLUDED.started_at, version = EXCLUDED.version`,
        [workerName, startedAt, version],
      );
    },
  },
  {
    name: "system-health",
    everyMs: 5 * 60_000,
    run: async () => {
      const results = await Promise.all([
        checkDatabase(pool),
        checkDisk(thresholds.dataDir, thresholds),
        checkBackup(pool, thresholds.backupMaxAgeHours),
        checkRestoreTest(pool, thresholds.restoreTestMaxAgeDays),
        checkConnectors(pool),
      ]);
      const transitions = await recordChecks(pool, results);
      for (const t of transitions) logger.info("santé : changement d'état", { ...t });
    },
  },
  {
    name: "connectors",
    everyMs: 60_000,
    run: async () => {
      for (const connector of await dueConnectors(pool)) {
        const definition = findDefinition(connector.kind);
        if (!definition) {
          logger.warn("connecteur sans code (type inconnu)", { connector: connector.id, kind: connector.kind });
          continue;
        }
        await runConnectorSync(pool, keyring, connector, definition, logger, connector.sync_requested_at ? "manual" : "schedule");
      }
    },
  },
  {
    name: "notifications-push",
    everyMs: 30_000,
    run: async () => {
      await drainEvents(pool, "notifications.push", async (event, client) => {
        if (event.type !== "notification.created") return;
        const id = String(event.payload.notificationId);
        await pushNotificationIfNeeded(client, id, sendPush);
      });
    },
  },
  {
    name: "housekeeping",
    everyMs: 24 * 60 * 60_000,
    run: async () => {
      // Le journal d'événements et le journal d'audit sont conservés : ce sont la mémoire de SYLAS.
      await pool.query(`DELETE FROM notifications WHERE read_at < now() - interval '180 days'`);
      await pool.query(`DELETE FROM connector_runs WHERE started_at < now() - interval '180 days'`);
      await pool.query(`DELETE FROM verification WHERE "expiresAt" < now() - interval '1 day'`);
      await pool.query(`DELETE FROM session WHERE "expiresAt" < now() - interval '7 days'`);
    },
  },
];

const scheduler = createScheduler(jobs, logger);

scheduler.start();
// Réveil immédiat quand un événement est validé (trigger events_notify de la migration 0004).
const listener = listenForEvents(databaseUrl(), () => void scheduler.trigger("notifications-push"), logger);
logger.info("worker démarré", { worker: workerName, version, push: Boolean(sendPush), dataDir: thresholds.dataDir });

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info("arrêt demandé", { signal });
  await listener.stop();
  await scheduler.stop();
  await pool.end();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
