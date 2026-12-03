import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { PaperlessAuthError, type PaperlessDownload } from "../domains/documents/paperless";
import type { PaperlessRemoteFactory } from "./paperless";
import { createPaperlessApi } from "./paperless/api";
import { paperlessConfigSchema, paperlessSecretsSchema } from "./paperless";
import { getConnector, readSecrets, requestSync, saveConnector, setConnectorEnabled } from "./store";

/**
 * Branchement de Paperless-ngx depuis Réglages › Documents. Comme pour les
 * autres comptes, SYLAS ESSAIE le jeton avant d'enregistrer quoi que ce soit ;
 * le jeton est ensuite chiffré en base et jamais renvoyé à l'écran.
 */
export const PAPERLESS_CONNECTOR_ID = "paperless";
const TEST_TIMEOUT_MS = 20_000;

export const paperlessConnectSchema = z.object({
  /** Adresse sur le réseau Docker du NAS (profil « documents ») : http://paperless:8000. */
  baseUrl: z.url().max(300).default("http://paperless:8000"),
  /** Adresse ouverte dans le navigateur, pour les liens (https://<domaine>:8010). */
  publicUrl: z.url().max(300).nullish(),
  token: z.string().trim().min(10).max(200),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
});

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function connectPaperless(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof paperlessConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  createRemote: PaperlessRemoteFactory = (config, signal) => createPaperlessApi({ ...config, signal, maxAttempts: 1 }),
): Promise<{ documents: number }> {
  const data = paperlessConnectSchema.parse(input);
  let documents: number;
  try {
    const remote = createRemote({ baseUrl: data.baseUrl, token: data.token }, AbortSignal.timeout(TEST_TIMEOUT_MS));
    documents = (await remote.documentIds()).length;
  } catch (error) {
    if (error instanceof PaperlessAuthError)
      throw new AppError("INVALID_INPUT", "jeton refusé par Paperless : recopie-le depuis « Mon profil »");
    const detail = error instanceof Error && /trop ancien/.test(error.message) ? error.message : "Paperless ne répond pas à cette adresse";
    throw new AppError("UNAVAILABLE", `${detail} : vérifie que le profil « documents » est démarré sur le NAS`);
  }
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: PAPERLESS_CONNECTOR_ID,
      kind: "paperless",
      label: "Paperless-ngx",
      contextId: data.contextId ?? null,
      config: { baseUrl: data.baseUrl, publicUrl: data.publicUrl ?? null },
      secrets: { token: data.token },
      syncIntervalMinutes: 15,
    });
    // Rebrancher relit toutes les fiches (Paperless restauré, autre instance) : relire ne change rien à ce qui est à jour.
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0, cursor = NULL WHERE id = $1`, [
      PAPERLESS_CONNECTOR_ID,
    ]);
    await setConnectorEnabled(client, PAPERLESS_CONNECTOR_ID, true, actor);
    await requestSync(client, PAPERLESS_CONNECTOR_ID, actor);
    await audit(client, {
      actor,
      action: "documents.paperless_connected",
      target: PAPERLESS_CONNECTOR_ID,
      details: { documents },
      ...meta,
    });
  });
  return { documents };
}

/**
 * Fichier d'un document rangé dans Paperless, pour « Ouvrir » depuis SYLAS
 * (version archivée en PDF quand elle existe) : le jeton reste côté serveur.
 */
export async function openPaperlessFile(
  pool: Pool,
  keyring: Keyring,
  connectorId: string,
  paperlessId: number,
  createRemote: PaperlessRemoteFactory = (config, signal) => createPaperlessApi({ ...config, signal }),
): Promise<PaperlessDownload | null> {
  const connector = await getConnector(pool, connectorId);
  if (!connector || connector.kind !== "paperless") return null;
  const config = paperlessConfigSchema.parse(connector.config);
  const { token } = paperlessSecretsSchema.parse(await readSecrets(pool, keyring, connectorId));
  try {
    return await createRemote({ baseUrl: config.baseUrl, token }, AbortSignal.timeout(60_000)).download(paperlessId);
  } catch (error) {
    if (error instanceof PaperlessAuthError)
      throw new AppError("UNAVAILABLE", "Paperless refuse le jeton : reconnecte-le dans Réglages › Documents");
    throw new AppError("UNAVAILABLE", "Paperless ne répond pas pour le moment");
  }
}
