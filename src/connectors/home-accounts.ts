import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { emitEvent } from "../lib/events/events";
import type { Keyring } from "../lib/crypto/field-encryption";
import { applyStates, getEntity, replaceSnapshot } from "../domains/home/entities";
import { checkServiceCall, memberRefusal } from "../domains/home/format";
import { HomeAssistantAuthError, HomeAssistantError } from "./home-assistant/api";
import {
  defaultHomeAssistantFactory,
  homeAssistantConfigSchema,
  homeAssistantSecretsSchema,
  type HomeAssistantFactory,
} from "./home-assistant";
import { getConnector, readSecrets, requestSync, saveConnector, setConnectorEnabled } from "./store";

/**
 * Home Assistant depuis SYLAS (lot 9, ADR 0035) : branchement (le jeton est
 * ESSAYÉ avant d'être gardé, chiffré), état, et les actions.
 *
 * Toute action passe par `runHomeService` : l'appareil doit être connu de la
 * copie, son domaine pilotable (jamais une serrure, l'alarme ni une porte
 * motorisée), le geste permis et ses paramètres bornés (`checkServiceCall`).
 * Le jeton reste côté serveur ; l'action n'est jamais rejouée.
 */
export const HOME_ASSISTANT_CONNECTOR_ID = "home-assistant";
const TEST_TIMEOUT_MS = 15_000;

export const homeAssistantConnectSchema = z.object({
  /** Adresse sur le réseau Docker du NAS (profil « maison »). */
  baseUrl: z.url().max(300).default("http://homeassistant:8123"),
  /** Adresse ouverte dans le navigateur (https://<domaine>:8040). */
  publicUrl: z.url().max(300).nullish(),
  token: z.string().trim().min(20).max(1000),
});

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function connectHomeAssistant(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof homeAssistantConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  create: HomeAssistantFactory = defaultHomeAssistantFactory,
): Promise<{ version: string; entities: number }> {
  const data = homeAssistantConnectSchema.parse(input);
  const api = create({ baseUrl: data.baseUrl, token: data.token }, AbortSignal.timeout(TEST_TIMEOUT_MS));
  let version: string;
  let states;
  let areas;
  try {
    await api.ping();
    version = (await api.config()).version;
    states = await api.states();
    areas = await api.areas();
  } catch (error) {
    if (error instanceof HomeAssistantAuthError) throw new AppError("INVALID_INPUT", "Home Assistant refuse ce jeton");
    throw new AppError(
      "UNAVAILABLE",
      "Home Assistant ne répond pas à cette adresse : vérifie que le profil « maison » est démarré sur le NAS",
    );
  }
  return withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: HOME_ASSISTANT_CONNECTOR_ID,
      kind: "home-assistant",
      label: "Home Assistant",
      config: { baseUrl: data.baseUrl, publicUrl: data.publicUrl ?? null, version },
      secrets: { token: data.token },
      syncIntervalMinutes: 5,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [
      HOME_ASSISTANT_CONNECTOR_ID,
    ]);
    await setConnectorEnabled(client, HOME_ASSISTANT_CONNECTOR_ID, true, actor);
    const snapshot = await replaceSnapshot(client, states, areas, actor);
    await audit(client, {
      actor,
      action: "home.connected",
      target: HOME_ASSISTANT_CONNECTOR_ID,
      details: { version, entities: snapshot.entities },
      ...meta,
    });
    return { version, entities: snapshot.entities };
  });
}

/** Débranche Home Assistant : le jeton est effacé, la copie de la maison aussi (elle ne serait plus à jour). */
export async function disconnectHomeAssistant(pool: Pool, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(pool, async (client) => {
    const removed = await client.query(`DELETE FROM connectors WHERE id = $1 AND kind = 'home-assistant'`, [HOME_ASSISTANT_CONNECTOR_ID]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "Home Assistant n'est pas branché");
    await client.query(`DELETE FROM home_entities`);
    await audit(client, { actor, action: "home.disconnected", target: HOME_ASSISTANT_CONNECTOR_ID, ...meta });
  });
}

export type HomeAssistantStatus = {
  connected: boolean;
  enabled: boolean;
  status: string | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  baseUrl: string | null;
  publicUrl: string | null;
  version: string | null;
};

export async function homeAssistantStatus(db: Queryable): Promise<HomeAssistantStatus> {
  const row = await getConnector(db, HOME_ASSISTANT_CONNECTOR_ID);
  if (!row || row.kind !== "home-assistant") {
    return {
      connected: false,
      enabled: false,
      status: null,
      lastSuccessAt: null,
      lastError: null,
      baseUrl: null,
      publicUrl: null,
      version: null,
    };
  }
  const config = homeAssistantConfigSchema.safeParse(row.config);
  return {
    connected: true,
    enabled: row.enabled,
    status: row.status,
    lastSuccessAt: row.last_success_at,
    lastError: row.last_error,
    baseUrl: config.success ? config.data.baseUrl : null,
    publicUrl: config.success ? config.data.publicUrl : null,
    version: config.success ? config.data.version : null,
  };
}

/** « Relire la maison » : le connecteur passe tout de suite. */
export async function refreshHome(db: Queryable, actor: Actor): Promise<{ connected: boolean }> {
  return withTransaction(db, async (client) => {
    const row = await getConnector(client, HOME_ASSISTANT_CONNECTOR_ID);
    if (!row?.enabled) return { connected: false };
    await requestSync(client, HOME_ASSISTANT_CONNECTOR_ID, actor);
    return { connected: true };
  });
}

export type HomeActionSource = "alex" | "automation" | "member";

/**
 * Un geste sur un appareil (allumer, tamiser, poser une scène…). Vérifié ici,
 * côté serveur, quelle que soit la page qui le demande ; jamais rejoué. Pour
 * un proche (`source: "member"`), seulement ce que `memberRefusal` permet.
 */
export async function runHomeService(
  pool: Pool,
  keyring: Keyring,
  input: { entityId: string; service: string; data?: Record<string, unknown> },
  actor: Actor,
  source: HomeActionSource,
  create: HomeAssistantFactory = defaultHomeAssistantFactory,
): Promise<{ changed: number }> {
  const row = await getConnector(pool, HOME_ASSISTANT_CONNECTOR_ID);
  if (!row?.enabled) throw new AppError("UNAVAILABLE", "Home Assistant n'est pas branché (Réglages › Maison)");
  const entity = await getEntity(pool, input.entityId);
  if (!entity) throw new AppError("NOT_FOUND", "appareil inconnu : relis la maison");
  // Un proche (lot 16) n'a que la part de la maison qu'on peut lui confier : vérifié ici, à chaque geste.
  const memberRefused = source === "member" ? memberRefusal(entity) : null;
  if (memberRefused) throw new AppError("FORBIDDEN", memberRefused);
  let call;
  try {
    call = checkServiceCall(entity, input.service, input.data ?? {});
  } catch (error) {
    throw new AppError("FORBIDDEN", (error as Error).message);
  }
  const config = homeAssistantConfigSchema.parse(row.config);
  const { token } = homeAssistantSecretsSchema.parse(await readSecrets(pool, keyring, HOME_ASSISTANT_CONNECTOR_ID));
  const api = create({ baseUrl: config.baseUrl, token }, AbortSignal.timeout(TEST_TIMEOUT_MS));
  let changed;
  try {
    changed = await api.callService(call.domain, call.service, entity.entityId, call.data);
  } catch (error) {
    if (error instanceof HomeAssistantAuthError)
      throw new AppError("UNAVAILABLE", "Home Assistant refuse le jeton : rebranche-le dans Réglages › Maison");
    if (error instanceof HomeAssistantError && error.status === 400)
      throw new AppError("INVALID_INPUT", "Home Assistant refuse ce geste pour cet appareil");
    throw new AppError("UNAVAILABLE", "Home Assistant ne répond pas pour le moment");
  }
  return withTransaction(pool, async (client) => {
    const updated = await applyStates(client, changed);
    await emitEvent(client, { type: "home.action", actor, payload: { domain: call.domain, service: call.service, source } });
    // Un geste peut en changer d'autres (scène) : la copie est relue au prochain passage du worker.
    await requestSync(client, HOME_ASSISTANT_CONNECTOR_ID, actor);
    return { changed: updated };
  });
}

/** Pose une scène (règles « Soirée Streameo » et « Mode absence »). */
export function applyScene(
  pool: Pool,
  keyring: Keyring,
  sceneId: string,
  actor: Actor,
  create: HomeAssistantFactory = defaultHomeAssistantFactory,
): Promise<{ changed: number }> {
  return runHomeService(pool, keyring, { entityId: sceneId, service: "turn_on" }, actor, "automation", create);
}

/** Home Assistant est-il branché et allumé ? (sans rien appeler) */
export async function homeAssistantReady(db: Queryable): Promise<boolean> {
  return Boolean((await getConnector(db, HOME_ASSISTANT_CONNECTOR_ID))?.enabled);
}
