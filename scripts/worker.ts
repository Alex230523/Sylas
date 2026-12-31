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
 * - envoi des changements vers l'extérieur (boîtes d'envoi des connecteurs :
 *   Apple Calendar, puis au lot 2 mails et applications du méga hub) toutes
 *   les 30 s, et dès qu'un événement du journal arrive (LISTEN) ; avant
 *   chaque lecture d'un compte, ses changements en attente partent d'abord ;
 * - fenêtre des occurrences des événements récurrents, chaque jour.
 *
 * Ajouts du lot 2 (mails, IA, centre d'automatisations, méga hub) :
 * - tri des mails par l'IA, toutes les 2 minutes et dès qu'un mail arrive ;
 * - centre d'automatisations (src/automations/engine.ts) : les règles qui
 *   réagissent au journal (réveillées par LISTEN), et les règles programmées
 *   (briefing du matin, revue du dimanche, digest, point hebdo, modèles de
 *   préparation et échéances récurrentes du lot 1…), vérifiées chaque minute.
 *
 * Ajouts du lot 4 (finances) :
 * - les budgets d'Actual sont des connecteurs comme les autres (synchro et
 *   boîte d'envoi des catégories, synchro bancaire demandée toutes les 8 h) ;
 * - classement des transactions par Claude, toutes les 5 minutes et dès
 *   qu'une synchro apporte des transactions (ADR 0027).
 *
 * Ajouts du lot 5 (sport et journal) :
 * - Strava est un connecteur (activités des 7 derniers jours, toutes les
 *   30 minutes) ; son cache est purgé chaque heure, branché ou non (ADR 0028) ;
 * - les règles du sport et du journal tournent dans le centre
 *   d'automatisations (séance enregistrée, forme du jour, entretien,
 *   habitudes cochées seules, journal du soir).
 * Les tâches d'un module coupé (Réglages › Modules) ne tournent pas.
 *
 * Arrêt propre sur SIGTERM (docker compose stop) : les tâches en cours finissent.
 */
import os from "node:os";
import { createPool } from "../src/lib/db";
import {
  databaseUrl,
  embeddingsService,
  encryptionKeyring,
  healthThresholds,
  logLevel,
  transcriptionService,
  vapidConfig,
  weatherBaseUrl,
} from "../src/lib/env";
import { createLogger } from "../src/lib/logger";
import { createScheduler, type Job } from "../src/lib/jobs/scheduler";
import { drainEvents } from "../src/lib/events/consume";
import { listenForEvents } from "../src/lib/events/listen";
import { pushNotificationIfNeeded, releaseHeldPushes, webPushSender } from "../src/lib/notifications/push";
import { threadPushPayload } from "../src/domains/messages/alerts";
import { checkBackup, checkConnectors, checkDatabase, checkDisk, checkRestoreTest, recordChecks } from "../src/lib/system/health";
import { dueConnectors, listConnectors } from "../src/connectors/store";
import { findDefinition } from "../src/connectors/registry";
import { runConnectorPush, runConnectorSync } from "../src/connectors/runner";
import { isModuleEnabled } from "../src/lib/modules/settings";
import { createTeiEmbedder, EmbeddingsUnavailableError } from "../src/connectors/embeddings/tei";
import { embedPendingNotes } from "../src/domains/notes/semantic";
import { extendOccurrenceWindows } from "../src/domains/calendar/events";
import { triagePending } from "../src/domains/mail/triage";
import { classifyPending } from "../src/domains/finances/classify";
import { purgeLogos } from "../src/domains/mail/logos";
import { purgeMedia } from "../src/domains/messages/medias";
import { purgeOutFiles } from "../src/domains/messages/outgoing-files";
import { transcribePending, TranscriptionError } from "../src/domains/messages/transcripts";
import { createWhisperTranscriber } from "../src/connectors/transcription/whisper";
import { purgeStravaCache } from "../src/domains/sport/strava";
import { expireOldProposals } from "../src/domains/assistant/proposals";
import { processAutomationEvents, runDueAutomations, startAutomations, type EngineDeps } from "../src/automations/engine";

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

// Dépendances des automatisations : Claude (clé résolue à chaque appel, plafond mensuel) et la météo.
const engineDeps: EngineDeps = { ai: { keyring }, weather: { baseUrl: weatherBaseUrl() }, logger };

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
        if (outcome.status === "ok" && (outcome.created || outcome.updated)) {
          // Agenda changé : les modèles de préparation passent tout de suite ; nouveaux mails : le tri aussi.
          if (definition.module === "agenda") {
            await pool.query(
              `UPDATE automation_rules SET run_requested_at = coalesce(run_requested_at, now()) WHERE id = 'preparation-evenements' AND enabled`,
            );
            void scheduler.trigger("automations-schedule");
          }
          if (definition.module === "mails") void scheduler.trigger("mail-triage");
          if (definition.module === "finances" && outcome.created) void scheduler.trigger("finance-classify");
        }
      }
    },
  },
  {
    // Boîtes d'envoi des connecteurs : agenda (lot 1), réponses et rangements de mails, fermetures du méga hub (lot 2).
    name: "connector-push",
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
    name: "mail-triage",
    everyMs: 2 * 60_000,
    run: async () => {
      if (!(await moduleOn("mails"))) return;
      const result = await triagePending(pool, engineDeps.ai, { limit: 20 });
      if (result.triaged || result.rules || result.failed) logger.info("mails triés", { ...result });
      // Encore des mails en attente : on continue tout de suite (sauf si l'IA est indisponible).
      if (!result.stoppedBecause && result.triaged + result.rules + result.failed >= 20) void scheduler.trigger("mail-triage");
    },
  },
  {
    // Classement des transactions par Claude (lot 4) : « auto si sûr », sinon proposé.
    name: "finance-classify",
    everyMs: 5 * 60_000,
    run: async () => {
      if (!(await moduleOn("finances"))) return;
      const result = await classifyPending(pool, engineDeps.ai, { limit: 100 });
      if (result.applied || result.proposed || result.unsure || result.failed) logger.info("transactions classées", { ...result });
      // Il en reste : on continue tout de suite (sauf si l'IA est indisponible, voir classifyPending).
      if (result.more) void scheduler.trigger("finance-classify");
    },
  },
  {
    name: "automations-events",
    everyMs: 30_000,
    run: async () => {
      if (!(await moduleOn("automatisations"))) return;
      await processAutomationEvents(pool, engineDeps);
      // Une règle « réveillée » par un événement (tri des captures…) tourne sans attendre la minute.
      void scheduler.trigger("automations-schedule");
    },
  },
  {
    name: "automations-schedule",
    everyMs: 60_000,
    run: async () => {
      if (!(await moduleOn("automatisations"))) return;
      const runs = await runDueAutomations(pool, engineDeps);
      if (runs) logger.info("automatisations programmées passées", { runs });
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
        await pushNotificationIfNeeded(client, id, sendPush, (db, n) => threadPushPayload(db, keyring, n));
      });
      // Plan unique 24 : la séance de concentration finie, ce qu'elle a retenu part en un message.
      const released = await releaseHeldPushes(pool, sendPush);
      if (released) logger.info("notifications retenues annoncées", { count: released });
    },
  },
  {
    // Cache Strava : 7 jours au plus (politique de l'API Strava, ADR 0028), même si Strava est débranché ou coupé.
    name: "strava-cache",
    everyMs: 60 * 60_000,
    run: async () => {
      const purged = await purgeStravaCache(pool);
      if (purged.activities || purged.gear || purged.notifications) logger.info("cache Strava purgé", { ...purged });
    },
  },
  {
    // Lot 7 · Recherche par le sens (ADR 0032) : empreintes des notes modifiées, par le service local du NAS.
    name: "notes-embeddings",
    everyMs: 2 * 60_000,
    run: async () => {
      const service = embeddingsService();
      if (!service || !(await moduleOn("notes"))) return;
      try {
        const done = await embedPendingNotes(pool, createTeiEmbedder(service), 20);
        if (done) logger.info("empreintes des notes calculées", { notes: done });
      } catch (error) {
        // Service arrêté ou en train de charger son modèle : on réessaie au prochain passage.
        if (error instanceof EmbeddingsUnavailableError) logger.warn("service d'empreintes indisponible", { reason: error.message });
        else throw error;
      }
    },
  },
  {
    // V7, étape 17B · Vocaux déjà demandés par Alex, écoutés par le moteur local (ADR 0066) : jamais un service distant.
    name: "messages-transcription",
    everyMs: 10_000,
    run: async () => {
      const service = transcriptionService();
      if (!service || !(await moduleOn("messages"))) return;
      try {
        const done = await transcribePending(pool, keyring, createWhisperTranscriber(service), "system");
        if (done) logger.info("vocaux écoutés", { count: done });
      } catch (error) {
        // Moteur arrêté ou en train de charger son modèle : le vocal garde sa place.
        if (error instanceof TranscriptionError) logger.warn("moteur de transcription indisponible");
        else throw error;
      }
    },
  },
  {
    name: "housekeeping",
    everyMs: 24 * 60 * 60_000,
    run: async () => {
      // Le journal d'événements et le journal d'audit sont conservés : ce sont la mémoire de SYLAS.
      await pool.query(`DELETE FROM notifications WHERE read_at < now() - interval '180 days'`);
      await pool.query(`DELETE FROM connector_runs WHERE started_at < now() - interval '180 days'`);
      await pool.query(`DELETE FROM automation_runs WHERE started_at < now() - interval '180 days'`);
      await pool.query(`DELETE FROM oauth_states WHERE expires_at < now() - interval '1 day'`);
      await expireOldProposals(pool);
      await purgeMedia(pool);
      await purgeOutFiles(pool);
      await purgeLogos(pool);
      await pool.query(`DELETE FROM verification WHERE "expiresAt" < now() - interval '1 day'`);
      await pool.query(`DELETE FROM session WHERE "expiresAt" < now() - interval '7 days'`);
    },
  },
];

const scheduler = createScheduler(jobs, logger);

async function moduleOn(id: string): Promise<boolean> {
  return isModuleEnabled(pool, id);
}

// Catalogue des automatisations inscrit en base ; le journal est pris là où il en est (pas de rattrapage de l'historique).
await startAutomations(pool);
scheduler.start();
// Réveil immédiat quand un événement est validé (trigger events_notify de la migration 0004).
const listener = listenForEvents(
  databaseUrl(),
  () => {
    void scheduler.trigger("notifications-push");
    // Un changement fait dans SYLAS (agenda, réponse à un mail, fermeture d'une tâche d'app) part en quelques secondes.
    void scheduler.trigger("connector-push");
    void scheduler.trigger("automations-events");
    void scheduler.trigger("mail-triage");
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
