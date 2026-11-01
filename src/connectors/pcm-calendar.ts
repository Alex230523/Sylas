import { z } from "zod";
import { syncCalendarList } from "../domains/calendar/calendars";
import { splitFeed } from "../domains/calendar/ics";
import { reconcileCalendar } from "../domains/calendar/sync";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Calendrier Powerchair Manager » : abonnement en lecture seule
 * au flux iCalendar personnel de PCM (Réglages de PCM → Calendrier → lien
 * d'abonnement, de la forme https://…/api/calendar/feed/<jeton>).
 *
 * Le flux contient matchs, entraînements et échéances du club, avec leur
 * statut (annulé). Les événements entrent dans l'agenda de SYLAS avec le
 * contexte du connecteur (Tigerstorm par défaut) et déclenchent les modèles
 * de préparation (« Match Tigerstorm »).
 *
 * L'adresse du flux contient un jeton personnel : c'est un SECRET (chiffré en
 * base, jamais affiché ni journalisé). Fonctionne avec tout flux .ics.
 */
export const FEED_CALENDAR_URL = "flux";
const MAX_FEED_BYTES = 5 * 1024 * 1024;

export const feedUrlSchema = z
  .url()
  .max(2000)
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
  }, "adresse https:// attendue");

export const pcmConfigSchema = z.object({ displayName: z.string().trim().min(1).max(120).default("Powerchair Manager") });
export const pcmSecretsSchema = z.object({ feedUrl: feedUrlSchema });

type Config = z.infer<typeof pcmConfigSchema>;
type Secrets = z.infer<typeof pcmSecretsSchema>;
type Cursor = { etag?: string | null; lastModified?: string | null };

/** Télécharge le flux ; `null` si inchangé depuis la dernière fois (HTTP 304). */
export async function downloadFeed(feedUrl: string, cursor: Cursor, signal?: AbortSignal): Promise<{ ics: string; cursor: Cursor } | null> {
  let response: Response;
  try {
    response = await fetch(feedUrl, {
      headers: {
        accept: "text/calendar",
        ...(cursor.etag ? { "if-none-match": cursor.etag } : {}),
        ...(cursor.lastModified ? { "if-modified-since": cursor.lastModified } : {}),
      },
      signal,
      redirect: "follow",
    });
  } catch {
    // Le message d'erreur de fetch peut contenir l'adresse (donc le jeton) : on ne le recopie pas.
    throw new Error("flux de calendrier injoignable (erreur réseau)");
  }
  if (response.status === 304) return null;
  if ([401, 403, 404].includes(response.status)) {
    throw new ConnectorAuthError("flux refusé : copie à nouveau le lien d'abonnement depuis Powerchair Manager");
  }
  if (!response.ok) throw new Error(`le flux de calendrier a répondu HTTP ${response.status}`);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_FEED_BYTES) throw new Error("flux de calendrier trop volumineux");
  const ics = await response.text();
  if (Buffer.byteLength(ics) > MAX_FEED_BYTES) throw new Error("flux de calendrier trop volumineux");
  if (!ics.includes("BEGIN:VCALENDAR")) throw new Error("le lien ne renvoie pas un calendrier (.ics)");
  return { ics, cursor: { etag: response.headers.get("etag"), lastModified: response.headers.get("last-modified") } };
}

export const pcmCalendar: ConnectorDefinition<Config, Secrets> = {
  kind: "pcm-calendar",
  module: "agenda",
  label: "Calendrier Powerchair Manager",
  description: "Matchs, entraînements et échéances de Tigerstorm, en lecture seule (abonnement .ics).",
  configSchema: pcmConfigSchema,
  secretsSchema: pcmSecretsSchema,
  defaultIntervalMinutes: 60,
  async sync(ctx) {
    const actor = `connector:${ctx.connectorId}` as const;
    await syncCalendarList(
      ctx.client,
      ctx.connectorId,
      [{ url: FEED_CALENDAR_URL, displayName: ctx.config.displayName, color: null, ctag: null }],
      { contextId: ctx.contextId, writable: false, actor },
    );
    const calendar = (
      await ctx.client.query<{ id: string; context_id: string | null; sync_enabled: boolean }>(
        `SELECT id, context_id, sync_enabled FROM calendars WHERE connector_id = $1 AND remote_url = $2`,
        [ctx.connectorId, FEED_CALENDAR_URL],
      )
    ).rows[0]!;
    if (!calendar.sync_enabled) return {};
    const previous = ctx.cursor ? (JSON.parse(ctx.cursor) as Cursor) : {};
    const download = await downloadFeed(ctx.secrets.feedUrl, previous, ctx.signal);
    if (!download) return {};
    const objects = splitFeed(download.ics);
    const byUid = new Map(objects.map((o) => [o.uid, o]));
    const counts = await reconcileCalendar(
      ctx.client,
      { id: calendar.id, connectorId: ctx.connectorId, contextId: calendar.context_id },
      objects.map((o) => ({ href: o.uid, etag: o.etag })),
      async (hrefs) => hrefs.flatMap((href) => (byUid.has(href) ? [{ href, etag: byUid.get(href)!.etag, ics: byUid.get(href)!.ics }] : [])),
      actor,
      { logger: ctx.logger },
    );
    await ctx.client.query(`UPDATE calendars SET last_synced_at = now() WHERE id = $1`, [calendar.id]);
    return { cursor: JSON.stringify(download.cursor), counts: { created: counts.created, updated: counts.updated + counts.deleted } };
  },
};
