import { z } from "zod";
import { AppError } from "../../lib/errors";
import { foreignKeyConstraint, withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveExternalItem } from "../../lib/items/items";
import type { RemoteCalendarInfo } from "./remote";

/**
 * Calendriers connus de SYLAS : ceux d'Apple Calendar (découverts à chaque
 * synchronisation) et l'abonnement Parasport Manager.
 *
 * Réglages d'Alex par calendrier : contexte (couleur et filtres), synchronisé
 * ou non, calendrier par défaut pour les événements créés dans SYLAS.
 */
/**
 * La casquette qu'un nom de calendrier désigne sans doute possible (plan
 * unique, étape 03) : la même liste que la migration 0049, qui l'a appliquée
 * aux calendriers déjà connus. « Teuf » → Amis, « Ménage » → Foyer.
 */
const CALENDAR_NAMES: Record<string, string> = Object.fromEntries(
  (
    [
      ["amis", ["teuf", "amis", "ami", "potes", "soirées", "soirees"]],
      ["famille", ["famille", "family"]],
      ["couple", ["couple", "amour", "nous"]],
      ["vacances", ["vacances", "voyages", "voyage", "holidays"]],
      ["foyer", ["ménage", "menage", "foyer", "maison", "courses"]],
      ["sport", ["sport", "entraînement", "entrainement", "salle"]],
      ["sante", ["santé", "sante", "médical", "medical"]],
    ] as const
  ).flatMap(([context, names]) => names.map((n) => [n, context])),
);

export function contextForCalendarName(name: string): string | null {
  return CALENDAR_NAMES[name.trim().toLowerCase()] ?? null;
}

export type Calendar = {
  id: string;
  connectorId: string;
  connectorLabel: string;
  remoteUrl: string;
  displayName: string;
  remoteColor: string | null;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  syncEnabled: boolean;
  writable: boolean;
  isDefault: boolean;
  /** Visible par les proches (espace « Calendrier »). */
  sharedWithMembers: boolean;
  ctag: string | null;
  lastSyncedAt: Date | null;
  removedAt: Date | null;
  eventCount: number;
};

type CalendarRecord = {
  id: string;
  connector_id: string;
  connector_label: string;
  remote_url: string;
  display_name: string;
  remote_color: string | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  sync_enabled: boolean;
  writable: boolean;
  is_default: boolean;
  shared_with_members: boolean;
  ctag: string | null;
  last_synced_at: Date | null;
  removed_at: Date | null;
  event_count: number;
};

const SELECT_CALENDAR = `
  SELECT cal.id, cal.connector_id, con.label AS connector_label, cal.remote_url, cal.display_name, cal.remote_color,
         cal.context_id, ctx.label AS context_label, ctx.color AS context_color, cal.sync_enabled, cal.writable,
         cal.is_default, cal.shared_with_members, cal.ctag, cal.last_synced_at, cal.removed_at,
         (SELECT count(*) FROM calendar_events e JOIN items i ON i.id = e.item_id
           WHERE e.calendar_id = cal.id AND i.archived_at IS NULL)::int AS event_count
    FROM calendars cal
    JOIN connectors con ON con.id = cal.connector_id
    LEFT JOIN contexts ctx ON ctx.id = cal.context_id`;

function toCalendar(r: CalendarRecord): Calendar {
  return {
    id: r.id,
    connectorId: r.connector_id,
    connectorLabel: r.connector_label,
    remoteUrl: r.remote_url,
    displayName: r.display_name,
    remoteColor: r.remote_color,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    syncEnabled: r.sync_enabled,
    writable: r.writable,
    isDefault: r.is_default,
    sharedWithMembers: r.shared_with_members,
    ctag: r.ctag,
    lastSyncedAt: r.last_synced_at,
    removedAt: r.removed_at,
    eventCount: r.event_count,
  };
}

export async function listCalendars(db: Queryable, options: { connectorId?: string; includeRemoved?: boolean } = {}): Promise<Calendar[]> {
  const rows = await db.query<CalendarRecord>(
    `${SELECT_CALENDAR}
      WHERE ($1::text IS NULL OR cal.connector_id = $1) AND ($2 OR cal.removed_at IS NULL)
      ORDER BY cal.removed_at NULLS FIRST, cal.position, cal.display_name`,
    [options.connectorId ?? null, options.includeRemoved ?? false],
  );
  return rows.rows.map(toCalendar);
}

export async function getCalendar(db: Queryable, id: string): Promise<Calendar | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<CalendarRecord>(`${SELECT_CALENDAR} WHERE cal.id = $1`, [id])).rows[0];
  return row ? toCalendar(row) : undefined;
}

/**
 * Calendrier où créer un événement : celui choisi ; sinon un calendrier du
 * contexte demandé (tâche Tigerstorm → calendrier Tigerstorm) ; sinon le
 * calendrier par défaut ; sinon le premier modifiable.
 */
export async function writableCalendarFor(
  db: Queryable,
  calendarId?: string | null,
  preferredContextId?: string | null,
): Promise<Calendar> {
  const calendars = (await listCalendars(db)).filter((c) => c.writable && c.syncEnabled);
  const chosen = calendarId
    ? calendars.find((c) => c.id === calendarId)
    : ((preferredContextId ? calendars.find((c) => c.contextId === preferredContextId) : undefined) ??
      calendars.find((c) => c.isDefault) ??
      calendars[0]);
  if (!chosen) {
    throw new AppError(
      "INVALID_INPUT",
      calendarId
        ? "ce calendrier n'accepte pas d'écriture"
        : "aucun calendrier modifiable : connecte Apple Calendar dans Réglages › Agenda",
    );
  }
  return chosen;
}

/**
 * Met la liste locale à jour d'après celle du serveur : nouveaux calendriers
 * ajoutés (synchronisés par défaut), noms et couleurs suivis, calendriers
 * disparus marqués « retirés » et leurs événements archivés.
 */
export async function syncCalendarList(
  client: PoolClient,
  connectorId: string,
  remote: RemoteCalendarInfo[],
  options: { contextId?: string | null; writable?: boolean; actor: Actor },
): Promise<void> {
  const seen: string[] = [];
  for (const calendar of remote) {
    seen.push(calendar.url);
    const name = calendar.displayName.slice(0, 120) || "Calendrier";
    // Un calendrier NOUVEAU au nom évident (« Teuf », « Ménage ») prend sa casquette, comme l'a fait 0049 pour
    // ceux d'avant — seulement si le connecteur n'en impose pas d'autre que Perso, et si elle existe encore.
    // Un calendrier déjà connu garde la sienne : c'est peut-être Alex qui l'a choisie (ON CONFLICT ne la touche pas).
    const byName = !options.contextId || options.contextId === "perso" ? contextForCalendarName(name) : null;
    await client.query(
      `INSERT INTO calendars (connector_id, remote_url, display_name, remote_color, context_id, writable)
       VALUES ($1, $2, $3, $4, coalesce((SELECT id FROM contexts WHERE id = $7 AND archived_at IS NULL), $5), $6)
       ON CONFLICT (connector_id, remote_url) DO UPDATE SET
         display_name = EXCLUDED.display_name, remote_color = EXCLUDED.remote_color, removed_at = NULL`,
      [connectorId, calendar.url, name, normalizeColor(calendar.color), options.contextId ?? null, options.writable ?? true, byName],
    );
  }
  const removed = await client.query<{ id: string }>(
    `UPDATE calendars SET removed_at = now(), is_default = false, ctag = NULL
      WHERE connector_id = $1 AND removed_at IS NULL AND NOT (remote_url = ANY($2::text[]))
      RETURNING id`,
    [connectorId, seen],
  );
  for (const { id } of removed.rows) await archiveCalendarEvents(client, id, options.actor);
  // Premier passage : un calendrier par défaut pour les créations (de préférence le calendrier principal d'iCloud).
  await client.query(
    `UPDATE calendars SET is_default = true
      WHERE id = (SELECT id FROM calendars WHERE writable AND sync_enabled AND removed_at IS NULL
                   ORDER BY (lower(display_name) = ANY(ARRAY['calendrier', 'calendar', 'domicile', 'home', 'perso', 'personnel'])) DESC,
                            position, display_name
                   LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM calendars WHERE is_default AND removed_at IS NULL)`,
  );
}

/** iCloud donne « #RRGGBBAA » ; la base garde « #RRGGBB ». */
function normalizeColor(color: string | null): string | null {
  const m = color ? /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(color.trim()) : null;
  return m ? `#${m[1]}` : null;
}

/** Archive tous les événements d'un calendrier (retiré chez la source). */
export async function archiveCalendarEvents(client: PoolClient, calendarId: string, actor: Actor): Promise<void> {
  const events = await client.query<{ item_id: string }>(`SELECT item_id FROM calendar_events WHERE calendar_id = $1`, [calendarId]);
  for (const { item_id } of events.rows) await archiveExternalItem(client, item_id, actor);
  await client.query(`DELETE FROM calendar_events WHERE calendar_id = $1`, [calendarId]);
}

export const calendarUpdateSchema = z
  .object({
    contextId: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .nullable()
      .optional(),
    syncEnabled: z.boolean().optional(),
    isDefault: z.literal(true).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

/**
 * Réglages d'un calendrier. Changer son contexte change celui de tous ses
 * événements (un événement par élément modifié dans le journal). Réactiver
 * la synchronisation oublie le ctag : la prochaine lecture est complète.
 */
export async function updateCalendar(
  db: Queryable,
  id: string,
  input: z.input<typeof calendarUpdateSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<Calendar> {
  const data = calendarUpdateSchema.parse(input);
  try {
    return await withTransaction(db, async (client) => {
      const current = (
        await client.query<{ context_id: string | null; sync_enabled: boolean; writable: boolean }>(
          `SELECT context_id, sync_enabled, writable FROM calendars WHERE id = $1 AND removed_at IS NULL FOR UPDATE`,
          [id],
        )
      ).rows[0];
      if (!current) throw new AppError("NOT_FOUND");
      if (data.contextId !== undefined && data.contextId !== current.context_id) {
        await client.query(`UPDATE calendars SET context_id = $2 WHERE id = $1`, [id, data.contextId]);
        const items = await client.query<{ id: string }>(
          // Un rendez-vous dont Alex a choisi la casquette à la main la garde (plan unique 03 : son choix d'abord, puis le calendrier).
          `UPDATE items SET context_id = $2
            WHERE id IN (SELECT item_id FROM calendar_events WHERE calendar_id = $1) AND context_id IS DISTINCT FROM $2
              AND NOT EXISTS (SELECT 1 FROM events ev WHERE ev.item_id = items.id AND ev.type = 'calendar.event_classified'
                                AND ev.payload->>'via' = 'manual')
            RETURNING id`,
          [id, data.contextId],
        );
        for (const item of items.rows) {
          await emitEvent(client, { type: "item.updated", actor, itemId: item.id, payload: { fields: ["context"] } });
        }
      }
      if (data.syncEnabled !== undefined && data.syncEnabled !== current.sync_enabled) {
        await client.query(
          `UPDATE calendars SET sync_enabled = $2, ctag = NULL, is_default = CASE WHEN $2 THEN is_default ELSE false END WHERE id = $1`,
          [id, data.syncEnabled],
        );
      }
      if (data.isDefault) {
        if (!current.writable) throw new AppError("INVALID_INPUT", "ce calendrier est en lecture seule");
        await client.query(`UPDATE calendars SET is_default = false WHERE is_default AND id <> $1`, [id]);
        await client.query(`UPDATE calendars SET is_default = true, sync_enabled = true WHERE id = $1`, [id]);
      }
      await audit(client, { actor, action: "calendar.calendar_updated", target: id, details: { fields: Object.keys(data) }, ...meta });
      return (await getCalendar(client, id))!;
    });
  } catch (error) {
    if (foreignKeyConstraint(error)) throw new AppError("INVALID_INPUT", "contexte introuvable");
    throw error;
  }
}
