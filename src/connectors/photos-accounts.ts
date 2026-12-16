import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { ImmichAuthError, isKnownPhoto, requestTripPhotos } from "../domains/travel/photos";
import { createImmichApi, isSupportedVersion, type ImmichApi } from "./immich/api";
import { immichConfigSchema, immichSecretsSchema } from "./immich";
import { getConnector, readSecrets, requestSync, saveConnector, setConnectorEnabled } from "./store";

/**
 * Branchement d'Immich depuis Réglages › Photos. SYLAS ESSAIE la clé avant
 * d'enregistrer quoi que ce soit (version du serveur, puis une recherche) ;
 * la clé est ensuite chiffrée en base et jamais renvoyée à l'écran.
 */
export const IMMICH_CONNECTOR_ID = "immich";
const TEST_TIMEOUT_MS = 20_000;

export const immichConnectSchema = z.object({
  /** Adresse sur le réseau Docker du NAS (profil « photos »). */
  baseUrl: z.url().max(300).default("http://immich-server:2283"),
  /** Adresse ouverte dans le navigateur (https://<domaine>:8030). */
  publicUrl: z.url().max(300).nullish(),
  apiKey: z.string().trim().min(20).max(200),
});

type Meta = { ipAddress?: string | null; userAgent?: string | null };
export type ImmichApiFactory = (config: { baseUrl: string; apiKey: string }, signal?: AbortSignal) => ImmichApi;

const defaultFactory: ImmichApiFactory = (config, signal) => createImmichApi({ ...config, signal, maxAttempts: 1 });

export async function connectImmich(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof immichConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  createApi: ImmichApiFactory = defaultFactory,
): Promise<{ version: string }> {
  const data = immichConnectSchema.parse(input);
  const api = createApi({ baseUrl: data.baseUrl, apiKey: data.apiKey }, AbortSignal.timeout(TEST_TIMEOUT_MS));
  let version: { major: number; minor: number; patch: number };
  try {
    version = await api.serverVersion();
  } catch {
    throw new AppError("UNAVAILABLE", "Immich ne répond pas à cette adresse : vérifie que le profil « photos » est démarré sur le NAS");
  }
  if (!isSupportedVersion(version)) {
    throw new AppError(
      "INVALID_INPUT",
      `Immich ${version.major}.${version.minor} est trop ancien : SYLAS demande la version 3.2 ou plus récente`,
    );
  }
  try {
    await api.checkAccess();
  } catch (error) {
    if (error instanceof ImmichAuthError) throw new AppError("INVALID_INPUT", error.message);
    throw new AppError("UNAVAILABLE", "Immich ne répond pas pour le moment");
  }
  const label = `${version.major}.${version.minor}.${version.patch}`;
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: IMMICH_CONNECTOR_ID,
      kind: "immich",
      label: "Immich",
      config: { baseUrl: data.baseUrl, publicUrl: data.publicUrl ?? null },
      secrets: { apiKey: data.apiKey },
      syncIntervalMinutes: 60,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0, cursor = NULL WHERE id = $1`, [
      IMMICH_CONNECTOR_ID,
    ]);
    await setConnectorEnabled(client, IMMICH_CONNECTOR_ID, true, actor);
    await requestSync(client, IMMICH_CONNECTOR_ID, actor);
    await audit(client, { actor, action: "photos.immich_connected", target: IMMICH_CONNECTOR_ID, details: { version: label }, ...meta });
  });
  return { version: label };
}

/** Débranche Immich : la clé est effacée ; les photos déjà lues (métadonnées) restent rattachées aux voyages. */
export async function disconnectImmich(pool: Pool, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(pool, async (client) => {
    const removed = await client.query(`DELETE FROM connectors WHERE id = $1 AND kind = 'immich'`, [IMMICH_CONNECTOR_ID]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "Immich n'est pas branché");
    await audit(client, { actor, action: "photos.immich_disconnected", target: IMMICH_CONNECTOR_ID, ...meta });
  });
}

export type ImmichStatus = {
  connected: boolean;
  enabled: boolean;
  status: string | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  baseUrl: string | null;
  publicUrl: string | null;
};

export async function immichStatus(db: Queryable): Promise<ImmichStatus> {
  const row = await getConnector(db, IMMICH_CONNECTOR_ID);
  if (!row || row.kind !== "immich") {
    return { connected: false, enabled: false, status: null, lastSuccessAt: null, lastError: null, baseUrl: null, publicUrl: null };
  }
  const config = immichConfigSchema.safeParse(row.config);
  return {
    connected: true,
    enabled: row.enabled,
    status: row.status,
    lastSuccessAt: row.last_success_at,
    lastError: row.last_error,
    baseUrl: config.success ? config.data.baseUrl : null,
    publicUrl: config.success ? config.data.publicUrl : null,
  };
}

/** « Relire les photos » d'un voyage : il passe en tête, et le connecteur est réveillé. */
export async function rereadTripPhotos(db: Queryable, tripId: string, actor: Actor): Promise<{ connected: boolean }> {
  return withTransaction(db, async (client) => {
    await requestTripPhotos(client, tripId);
    const row = await getConnector(client, IMMICH_CONNECTOR_ID);
    if (!row?.enabled) return { connected: false };
    await requestSync(client, IMMICH_CONNECTOR_ID, actor);
    return { connected: true };
  });
}

/**
 * Vignette d'une photo d'un voyage, pour la route qui la montre : la clé
 * reste côté serveur, et seule une photo rattachée à un voyage est servie.
 */
export async function photoThumbnail(
  pool: Pool,
  keyring: Keyring,
  assetId: string,
  size: "thumbnail" | "preview",
  createApi: ImmichApiFactory = (config, signal) => createImmichApi({ ...config, signal }),
): Promise<{ contentType: string; body: ArrayBuffer } | null> {
  if (!(await isKnownPhoto(pool, assetId))) return null;
  const row = await getConnector(pool, IMMICH_CONNECTOR_ID);
  if (!row?.enabled) return null;
  const config = immichConfigSchema.parse(row.config);
  const { apiKey } = immichSecretsSchema.parse(await readSecrets(pool, keyring, IMMICH_CONNECTOR_ID));
  try {
    return await createApi({ baseUrl: config.baseUrl, apiKey }, AbortSignal.timeout(30_000)).thumbnail(assetId, size);
  } catch (error) {
    if (error instanceof ImmichAuthError) throw new AppError("UNAVAILABLE", "Immich refuse la clé : rebranche-le dans Réglages › Photos");
    throw new AppError("UNAVAILABLE", "Immich ne répond pas pour le moment");
  }
}
