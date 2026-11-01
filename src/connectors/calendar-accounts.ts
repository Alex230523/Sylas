import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { syncCalendarList } from "../domains/calendar/calendars";
import { CalendarAuthError } from "../domains/calendar/remote";
import { splitFeed } from "../domains/calendar/ics";
import { createCalDavRemote } from "./caldav/remote";
import type { RemoteFactory } from "./icloud-caldav";
import { downloadFeed, feedUrlSchema } from "./pcm-calendar";
import { requestSync, saveConnector, setConnectorEnabled } from "./store";
import { ConnectorAuthError } from "./types";

/**
 * Branchement des comptes d'agenda depuis Réglages › Agenda.
 *
 * Avant d'enregistrer quoi que ce soit, SYLAS ESSAIE les identifiants (ou le
 * lien) : Alex sait tout de suite si c'est bon, et un mot de passe faux n'est
 * jamais gardé. Les secrets sont chiffrés par saveConnector ; l'audit note
 * l'action, jamais l'identifiant ni le mot de passe.
 */
export const ICLOUD_CONNECTOR_ID = "icloud";
export const PCM_CONNECTOR_ID = "pcm";
const TEST_TIMEOUT_MS = 25_000;

export const icloudConnectSchema = z.object({
  username: z.string().trim().min(3).max(200),
  // Format Apple : xxxx-xxxx-xxxx-xxxx ; on accepte aussi sans tirets ou un autre service CalDAV.
  password: z.string().trim().min(4).max(200),
  serverUrl: z.url().max(500).default("https://caldav.icloud.com"),
});

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function connectICloud(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof icloudConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  createRemote: RemoteFactory = createCalDavRemote,
): Promise<{ calendars: number }> {
  const data = icloudConnectSchema.parse(input);
  const signal = AbortSignal.timeout(TEST_TIMEOUT_MS);
  let calendars;
  try {
    const remote = await createRemote({ serverUrl: data.serverUrl, username: data.username, password: data.password }, signal);
    calendars = await remote.listCalendars();
  } catch (error) {
    if (error instanceof CalendarAuthError) {
      throw new AppError(
        "INVALID_INPUT",
        "identifiants refusés : utilise ton identifiant Apple et un mot de passe d'application (pas ton mot de passe Apple)",
      );
    }
    throw new AppError("UNAVAILABLE", "iCloud ne répond pas pour le moment : réessaie dans quelques minutes");
  }
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: ICLOUD_CONNECTOR_ID,
      kind: "icloud-caldav",
      label: "Apple Calendar",
      config: { serverUrl: data.serverUrl },
      secrets: { username: data.username, password: data.password },
      syncIntervalMinutes: 10,
    });
    // Repartir de zéro après un changement de compte : statut et erreurs effacés.
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [
      ICLOUD_CONNECTOR_ID,
    ]);
    await syncCalendarList(client, ICLOUD_CONNECTOR_ID, calendars, { writable: true, actor });
    await setConnectorEnabled(client, ICLOUD_CONNECTOR_ID, true, actor);
    await requestSync(client, ICLOUD_CONNECTOR_ID, actor);
    await audit(client, {
      actor,
      action: "calendar.account_connected",
      target: ICLOUD_CONNECTOR_ID,
      details: { calendars: calendars.length },
      ...meta,
    });
  });
  return { calendars: calendars.length };
}

export const pcmConnectSchema = z.object({
  feedUrl: feedUrlSchema,
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
});

export async function connectPcmFeed(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof pcmConnectSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<{ events: number }> {
  const data = pcmConnectSchema.parse(input);
  let events: number;
  try {
    const download = await downloadFeed(data.feedUrl, {}, AbortSignal.timeout(TEST_TIMEOUT_MS));
    events = download ? splitFeed(download.ics).length : 0;
  } catch (error) {
    if (error instanceof ConnectorAuthError)
      throw new AppError("INVALID_INPUT", "lien refusé : copie à nouveau le lien d'abonnement depuis Powerchair Manager");
    throw new AppError("INVALID_INPUT", error instanceof Error ? error.message : "flux illisible");
  }
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: PCM_CONNECTOR_ID,
      kind: "pcm-calendar",
      label: "Powerchair Manager",
      contextId: data.contextId === undefined ? "tigerstorm" : data.contextId,
      config: { displayName: "Powerchair Manager" },
      secrets: { feedUrl: data.feedUrl },
      syncIntervalMinutes: 60,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0, cursor = NULL WHERE id = $1`, [
      PCM_CONNECTOR_ID,
    ]);
    await setConnectorEnabled(client, PCM_CONNECTOR_ID, true, actor);
    await requestSync(client, PCM_CONNECTOR_ID, actor);
    await audit(client, { actor, action: "calendar.account_connected", target: PCM_CONNECTOR_ID, details: { events }, ...meta });
  });
  return { events };
}
