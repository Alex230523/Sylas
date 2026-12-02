import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { syncAddressBookList } from "../domains/crm/address-books";
import { ContactsAuthError } from "../domains/crm/remote";
import { createCardDavRemote } from "./carddav/remote";
import { ICLOUD_CONNECTOR_ID } from "./calendar-accounts";
import type { ContactsRemoteFactory } from "./icloud-carddav";
import { getConnector, readSecrets, requestSync, saveConnector, setConnectorEnabled } from "./store";

/**
 * Branchement des contacts iCloud depuis Réglages › Contacts.
 *
 * Comme pour l'agenda, SYLAS ESSAIE les identifiants avant d'enregistrer
 * quoi que ce soit. Si l'agenda iCloud est déjà branché, Alex peut réutiliser
 * son identifiant et son mot de passe d'application sans les retaper : ils
 * sont déchiffrés ici, ré-chiffrés pour le connecteur des contacts (contexte
 * différent), et jamais renvoyés à l'écran.
 */
export const CONTACTS_CONNECTOR_ID = "icloud-contacts";
const TEST_TIMEOUT_MS = 25_000;

export const contactsConnectSchema = z.union([
  z.object({
    useCalendarAccount: z.literal(true),
    serverUrl: z.url().max(500).default("https://contacts.icloud.com"),
  }),
  z.object({
    useCalendarAccount: z.literal(false).default(false),
    username: z.string().trim().min(3).max(200),
    password: z.string().trim().min(4).max(200),
    serverUrl: z.url().max(500).default("https://contacts.icloud.com"),
  }),
]);

type Meta = { ipAddress?: string | null; userAgent?: string | null };

async function calendarCredentials(pool: Pool, keyring: Keyring): Promise<{ username: string; password: string }> {
  const calendar = await getConnector(pool, ICLOUD_CONNECTOR_ID);
  if (calendar?.kind !== "icloud-caldav" || !calendar.has_secrets) {
    throw new AppError("INVALID_INPUT", "l'agenda iCloud n'est pas branché : saisis l'identifiant Apple et le mot de passe d'application");
  }
  return z.object({ username: z.string(), password: z.string() }).parse(await readSecrets(pool, keyring, ICLOUD_CONNECTOR_ID));
}

export async function connectContacts(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof contactsConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  createRemote: ContactsRemoteFactory = createCardDavRemote,
): Promise<{ addressBooks: number }> {
  const data = contactsConnectSchema.parse(input);
  const credentials = data.useCalendarAccount
    ? await calendarCredentials(pool, keyring)
    : { username: data.username, password: data.password };
  let books;
  try {
    const remote = await createRemote({ serverUrl: data.serverUrl, ...credentials }, AbortSignal.timeout(TEST_TIMEOUT_MS));
    books = await remote.listAddressBooks();
  } catch (error) {
    if (error instanceof ContactsAuthError) {
      throw new AppError(
        "INVALID_INPUT",
        "identifiants refusés : utilise ton identifiant Apple et un mot de passe d'application (pas ton mot de passe Apple)",
      );
    }
    throw new AppError("UNAVAILABLE", "iCloud ne répond pas pour le moment : réessaie dans quelques minutes");
  }
  if (!books.length) throw new AppError("INVALID_INPUT", "aucun carnet d'adresses trouvé sur ce compte");
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: CONTACTS_CONNECTOR_ID,
      kind: "icloud-carddav",
      label: "Contacts iCloud",
      config: { serverUrl: data.serverUrl },
      secrets: credentials,
      syncIntervalMinutes: 15,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [
      CONTACTS_CONNECTOR_ID,
    ]);
    await syncAddressBookList(client, CONTACTS_CONNECTOR_ID, books, actor);
    await setConnectorEnabled(client, CONTACTS_CONNECTOR_ID, true, actor);
    await requestSync(client, CONTACTS_CONNECTOR_ID, actor);
    await audit(client, {
      actor,
      action: "crm.account_connected",
      target: CONTACTS_CONNECTOR_ID,
      details: { addressBooks: books.length, reusedCalendarAccount: data.useCalendarAccount },
      ...meta,
    });
  });
  return { addressBooks: books.length };
}
