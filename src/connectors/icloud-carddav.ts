import { z } from "zod";
import { pullContacts, pushContactOutbox } from "../domains/crm/sync";
import { ContactsAuthError, type ContactsRemote } from "../domains/crm/remote";
import { createCardDavRemote, type CardDavCredentials } from "./carddav/remote";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Contacts iCloud (CardDAV) » — contacts dans les deux sens (ADR 0023).
 *
 * - `sync` (toutes les 15 minutes, ou « Synchroniser maintenant ») : lit les
 *   carnets et les fiches modifiées (src/domains/crm/sync.ts) ;
 * - `push` (toutes les 30 secondes et dès qu'Alex change une personne) :
 *   envoie la boîte d'envoi avec contrôle de version (ETag).
 *
 * Accès : identifiant Apple + MOT DE PASSE D'APPLICATION, chiffrés en base
 * (le même mot de passe que l'agenda convient ; un mot de passe par service
 * se révoque plus finement). Le serveur est modifiable pour un autre service
 * CardDAV (et pour les tests).
 */
export const contactsConfigSchema = z.object({ serverUrl: z.url().default("https://contacts.icloud.com") });
export const contactsSecretsSchema = z.object({
  username: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(200),
});

type Config = z.infer<typeof contactsConfigSchema>;
type Secrets = z.infer<typeof contactsSecretsSchema>;
export type ContactsRemoteFactory = (credentials: CardDavCredentials, signal?: AbortSignal) => Promise<ContactsRemote>;

const AUTH_MESSAGE = "identifiants refusés par iCloud : vérifie l'identifiant Apple et le mot de passe d'application (Réglages › Contacts)";

async function authGuard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ContactsAuthError) throw new ConnectorAuthError(AUTH_MESSAGE);
    throw error;
  }
}

export function icloudCardDavConnector(createRemote: ContactsRemoteFactory = createCardDavRemote): ConnectorDefinition<Config, Secrets> {
  const connect = (config: Config, secrets: Secrets, signal?: AbortSignal) =>
    createRemote({ serverUrl: config.serverUrl, username: secrets.username, password: secrets.password }, signal);
  return {
    kind: "icloud-carddav",
    module: "crm",
    label: "Contacts iCloud (CardDAV)",
    description: "Contacts de l'iPhone, synchronisés dans les deux sens (ajout, modification, suppression).",
    configSchema: contactsConfigSchema,
    secretsSchema: contactsSecretsSchema,
    defaultIntervalMinutes: 15,
    sync: (ctx) =>
      authGuard(async () => {
        const remote = await connect(ctx.config, ctx.secrets, ctx.signal);
        const counts = await pullContacts(ctx.client, ctx.connectorId, remote, {
          actor: `connector:${ctx.connectorId}`,
          logger: ctx.logger,
        });
        if (counts.skipped) ctx.logger.info("fiches de contact ignorées (groupes ou illisibles)", { skipped: counts.skipped });
        return { counts: { created: counts.created, updated: counts.updated + counts.deleted } };
      }),
    push: (ctx) =>
      authGuard(async () => {
        const result = await pushContactOutbox(ctx.pool, ctx.connectorId, () => connect(ctx.config, ctx.secrets, ctx.signal), {
          actor: `connector:${ctx.connectorId}`,
          logger: ctx.logger,
        });
        return { pushed: result.pushed, conflicts: result.conflict };
      }),
  };
}

export const icloudCardDav = icloudCardDavConnector();
