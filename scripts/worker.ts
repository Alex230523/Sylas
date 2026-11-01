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
 * Ajouts du lot 1 (agenda et tâches) :
 * - envoi des changements d'agenda vers Apple Calendar toutes les 30 s, et
 *   dès qu'un événement du journal arrive (LISTEN) ; avant chaque lecture d'un
 *   compte, ses changements en attente partent d'abord ;
 * - modèles de préparation/suivi et échéances récurrentes, toutes les 10 min ;
 * - fenêtre des occurrences des événements récurrents, chaque jour.
 * Les tâches d'un module coupé (Réglages › Modules) ne tournent pas.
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
import { dueConnectors, listConnectors } from "../src/connectors/store";
import { findDefinition } from "../src/connectors/registry";
import { runConnectorPush, runConnectorSync } from "../src/connectors/runner";
import { isModuleEnabled } from "../src/lib/modules/settings";
import { extendOccurrenceWindows } from "../src/domains/calendar/events";
import { generateDeadlineTasks } from "../src/domains/tasks/deadlines";
import { prepareUpcomingEvents } from "../src/automations/event-preparation";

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
        if (definition.module && !(await moduleOn(definition.module))) continue;
        // Les changements faits dans SYLAS partent AVANT la lecture : la lecture voit ainsi l'état final.
        if (definition.push) await runConnectorPush(pool, keyring, connector, definition, logger);
        const outcome = await runConnectorSync(
          pool,
          keyring,
          connector,
          definition,
          logger,
          connector.sync_requested_at ? "manual" : "schedule",
        );
        if (outcome.status === "ok" && (outcome.created || outcome.updated)) void scheduler.trigger("task-automations");
      }
    },
  },
  {
    name: "calendar-push",
    everyMs: 30_000,
    run: async () => {
      for (const connector of await listConnectors(pool)) {
        const definition = findDefinition(connector.kind);
        if (!connector.enabled || connector.status === "needs_auth" || !definition?.push) continue;
        if (definition.module && !(await moduleOn(definition.module))) continue;
        await runConnectorPush(pool, keyring, connector, definition, logger);
      }
    },
  },
  {
    name: "task-automations",
    everyMs: 10 * 60_000,
    run: async () => {
      if (!(await moduleOn("taches"))) return;
      const deadlines = await generateDeadlineTasks(pool, "automation:echeances-recurrentes");
      const prepared = (await moduleOn("agenda")) ? await prepareUpcomingEvents(pool) : 0;
      if (deadlines || prepared) logger.info("tâches créées par les automatisations", { deadlines, prepared });
    },
  },
  {
    name: "calendar-occurrences",
    everyMs: 24 * 60 * 60_000,
    run: async () => {
      if (!(await moduleOn("agenda"))) return;
      const extended = await extendOccurrenceWindows(pool);
      if (extended) logger.info("occurrences prolongées", { events: extended });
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

async function moduleOn(id: string): Promise<boolean> {
  return isModuleEnabled(pool, id);
}

scheduler.start();
// Réveil immédiat quand un événement est validé (trigger events_notify de la migration 0004).
const listener = listenForEvents(
  databaseUrl(),
  () => {
    void scheduler.trigger("notifications-push");
    // Un changement d'agenda fait dans SYLAS part vers Apple Calendar en quelques secondes.
    void scheduler.trigger("calendar-push");
  },
  logger,
);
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
