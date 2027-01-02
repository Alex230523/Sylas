import "server-only";
import { createPool, type Pool } from "@/lib/db";
import {
  authSecret,
  databaseUrl,
  encryptionKeyring,
  googleRoutesService,
  irailService,
  logLevel,
  publicUrl,
  sessionHours,
  vapidConfig,
} from "@/lib/env";
import { createAuth, type Auth } from "@/lib/auth/config";
import { createLogger, type Logger } from "@/lib/logger";
import type { Keyring } from "@/lib/crypto/field-encryption";
import { webPushSender, type PushSender } from "@/lib/notifications/push";
import { createGoogleRoutesClient } from "@/connectors/google-routes";
import { createIRailClient } from "@/connectors/irail";
import type { RouteSourceFactory } from "@/domains/calendar/routes";
import type { TrainSource } from "@/domains/travel/trains";
import { timePool } from "./slow-requests";

/**
 * Instances partagées du serveur web (pool PostgreSQL, Better Auth, trousseau,
 * journal technique), créées à la première utilisation puis réutilisées.
 *
 * Elles sont rangées sur globalThis : en développement, le rechargement à chaud
 * de Next.js réévalue les modules, et sans cela chaque modification ouvrirait
 * un nouveau pool de connexions.
 */
type Runtime = {
  pool?: Pool;
  auth?: Auth;
  keyring?: Keyring;
  logger?: Logger;
  push?: PushSender | null;
  trains?: TrainSource | null;
};

const runtime = ((globalThis as { __sylas?: Runtime }).__sylas ??= {});

export function getPool(): Pool {
  // Chronométré pour le journal des pages lentes (Réglages › Système) : requêtes et attente d'une connexion.
  return (runtime.pool ??= timePool(createPool({ connectionString: databaseUrl(), applicationName: "sylas-web", max: 20 })));
}

export function getAuth(): Auth {
  return (runtime.auth ??= createAuth({
    pool: getPool(),
    baseUrl: publicUrl(),
    secret: authSecret(),
    sessionHours: sessionHours(),
  }));
}

export function getKeyring(): Keyring {
  return (runtime.keyring ??= encryptionKeyring());
}

export function getLogger(): Logger {
  return (runtime.logger ??= createLogger(logLevel(), { process: "web" }));
}

/** Expéditeur Web Push, ou null si les clés VAPID ne sont pas configurées. */
export function getPushSender(): PushSender | null {
  if (runtime.push === undefined) {
    const config = vapidConfig();
    runtime.push = config ? webPushSender(config) : null;
  }
  return runtime.push;
}

/** Itinéraires Google (ADR 0086) : de quoi fabriquer un client pour la clé d'Alex, ou null si coupé (SYLAS_GOOGLE_ROUTES_URL=off). */
export function getRouteSourceFactory(): RouteSourceFactory | null {
  const service = googleRoutesService();
  return service ? (apiKey) => createGoogleRoutesClient({ apiKey, baseUrl: service.baseUrl }) : null;
}

/** iRail (lot 20), ou null si coupé (SYLAS_IRAIL_URL=off). Un seul client : son cache sert à tout le serveur. */
export function getTrainSource(): TrainSource | null {
  if (runtime.trains === undefined) {
    const service = irailService();
    runtime.trains = service ? createIRailClient({ baseUrl: service.baseUrl }) : null;
  }
  return runtime.trains;
}
