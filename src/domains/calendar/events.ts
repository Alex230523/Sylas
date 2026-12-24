import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import { archiveExternalItem, createItem, updateItem, upsertExternalItem } from "../../lib/items/items";
import { addDays, isLocalDate, localDate, localTime, startOfLocalDay, zonedTimeToInstant } from "../../lib/time";
import {
  buildEventObject,
  contentHash,
  cutSeries,
  eventParticipantEmails,
  eventReminderMinutes,
  expandOccurrences,
  parseEventObject,
  patchEventObject,
  type EventFields,
} from "./ics";
import { writableCalendarFor } from "./calendars";
import type { RemoteObject } from "./remote";

/**
 * Événements de l'agenda : copie locale des objets de la source, et
 * changements faits dans SYLAS (création, modification, suppression), mis en
 * boîte d'envoi pour Apple Calendar (ADR 0014).
 *
 * Règles :
 * - un changement local est visible TOUT DE SUITE dans SYLAS (état
 *   `pending_*`) ; le worker l'envoie ensuite à iCloud ;
 * - tant qu'un changement local attend, la synchronisation ne remplace pas
 *   l'événement par la version du serveur (le conflit éventuel est traité à
 *   l'envoi, par l'ETag) ;
 * - une série récurrente ne se modifie depuis SYLAS que dans son titre, son
 *   lieu et ses notes ; ses horaires restent à changer dans Apple Calendar.
 */
export const OCCURRENCE_PAST_DAYS = 90;
export const OCCURRENCE_FUTURE_DAYS = 400;

export type CalendarEvent = {
  id: string;
  title: string;
  notes: string | null;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  recurring: boolean;
  status: "confirmed" | "tentative" | "cancelled";
  syncState: "synced" | "pending_create" | "pending_update" | "pending_delete";
  calendarId: string;
  calendarName: string;
  writable: boolean;
  connectorId: string;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
};

type EventRecord = {
  item_id: string;
  calendar_id: string;
  href: string;
  uid: string;
  etag: string | null;
  ics: string;
  starts_at: Date;
  ends_at: Date;
  all_day: boolean;
  location: string | null;
  recurring: boolean;
  status: CalendarEvent["status"];
  sync_state: CalendarEvent["syncState"];
  title: string;
  notes: string | null;
  calendar_name: string;
  connector_id: string;
  remote_url: string;
  writable: boolean;
  sync_enabled: boolean;
  removed_at: Date | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
};

const SELECT_EVENT = `
  SELECT e.item_id, e.calendar_id, e.href, e.uid, e.etag, e.ics, e.starts_at, e.ends_at, e.all_day, e.location, e.recurring,
         e.status, e.sync_state, i.title, i.summary AS notes, cal.display_name AS calendar_name, cal.connector_id,
         cal.remote_url, cal.writable, cal.sync_enabled, cal.removed_at, i.context_id, ctx.label AS context_label, ctx.color AS context_color
    FROM calendar_events e
    JOIN items i ON i.id = e.item_id
    JOIN calendars cal ON cal.id = e.calendar_id
    LEFT JOIN contexts ctx ON ctx.id = i.context_id`;

function toEvent(r: EventRecord): CalendarEvent {
  return {
    id: r.item_id,
    title: r.title,
    notes: r.notes,
    location: r.location,
    start: r.starts_at,
    end: r.ends_at,
    allDay: r.all_day,
    recurring: r.recurring,
    status: r.status,
    syncState: r.sync_state,
    calendarId: r.calendar_id,
    calendarName: r.calendar_name,
    writable: r.writable && r.sync_enabled && !r.removed_at,
    connectorId: r.connector_id,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
  };
}

export async function getCalendarEvent(db: Queryable, id: string): Promise<CalendarEvent | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<EventRecord>(`${SELECT_EVENT} WHERE e.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toEvent(row) : undefined;
}

// ── Copie locale des objets de la source ─────────────────────────────────

/** Recalcule les occurrences d'un événement dans la fenêtre glissante. */
export async function recomputeOccurrences(client: PoolClient, itemId: string, ics: string, now = new Date()): Promise<void> {
  const windowStart = new Date(now.getTime() - OCCURRENCE_PAST_DAYS * 86_400_000);
  const windowEnd = new Date(now.getTime() + OCCURRENCE_FUTURE_DAYS * 86_400_000);
  const occurrences = expandOccurrences(ics, windowStart, windowEnd);
  await client.query(`DELETE FROM calendar_occurrences WHERE event_item_id = $1`, [itemId]);
  if (occurrences.length) {
    await client.query(
      `INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day, title)
       SELECT $1, * FROM unnest($2::timestamptz[], $3::timestamptz[], $4::boolean[], $5::text[])
       ON CONFLICT DO NOTHING`,
      [
        itemId,
        occurrences.map((o) => o.start),
        occurrences.map((o) => o.end),
        occurrences.map((o) => o.allDay),
        occurrences.map((o) => o.title),
      ],
    );
  }
  await client.query(`UPDATE calendar_events SET occurrences_until = $2 WHERE item_id = $1`, [itemId, windowEnd]);
}

export type ApplyOutcome = "created" | "updated" | "unchanged";

/**
 * Range un objet reçu de la source (synchronisation) : élément + ligne
 * d'agenda + occurrences. Idempotent : le même objet deux fois ne change rien.
 */
export async function applyRemoteObject(
  client: PoolClient,
  calendar: { id: string; connectorId: string; contextId: string | null },
  object: RemoteObject,
  actor: Actor,
  now = new Date(),
): Promise<ApplyOutcome> {
  const parsed = parseEventObject(object.ics);
  const existing = (
    await client.query<{ item_id: string; ics: string; etag: string | null }>(
      `SELECT item_id, ics, etag FROM calendar_events WHERE calendar_id = $1 AND href = $2 FOR UPDATE`,
      [calendar.id, object.href],
    )
  ).rows[0];
  // La casquette et les métadonnées d'un rendez-vous déjà connu restent celles de SYLAS : un choix d'Alex,
  // un rangement par cercle ou le changement de casquette de son calendrier (qui les réécrit tous) ne doivent
  // pas être défaits à chaque synchronisation (plan unique, étape 03). Seul un rendez-vous nouveau prend celle du calendrier.
  const local = existing
    ? (
        await client.query<{ context_id: string | null; metadata: Record<string, unknown> }>(
          `SELECT context_id, metadata FROM items WHERE id = $1`,
          [existing.item_id],
        )
      ).rows[0]
    : undefined;
  const { item, outcome } = await upsertExternalItem(
    client,
    {
      kind: "event",
      title: parsed.summary.slice(0, 500),
      summary: parsed.description?.slice(0, 5000) ?? null,
      contextId: local ? local.context_id : calendar.contextId,
      ...(local ? { metadata: local.metadata } : {}),
      source: calendar.connectorId,
      externalId: object.href,
      occurredAt: parsed.start,
    },
    actor,
  );
  const values = [
    item.id,
    calendar.id,
    object.href,
    parsed.uid,
    object.etag,
    object.ics,
    parsed.start,
    parsed.end,
    parsed.allDay,
    parsed.location?.slice(0, 500) ?? null,
    parsed.recurring,
    parsed.status,
  ];
  if (!existing) {
    await client.query(
      `INSERT INTO calendar_events (item_id, calendar_id, href, uid, etag, ics, starts_at, ends_at, all_day, location, recurring, status, sync_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'synced')`,
      values,
    );
  } else if (existing.ics !== object.ics || existing.etag !== object.etag) {
    await client.query(
      `UPDATE calendar_events SET calendar_id = $2, href = $3, uid = $4, etag = $5, ics = $6, starts_at = $7, ends_at = $8,
              all_day = $9, location = $10, recurring = $11, status = $12, sync_state = 'synced'
        WHERE item_id = $1`,
      values,
    );
  } else {
    // Rien de nouveau, mais un changement local a pu être annulé par un conflit : on revient à l'état « synchronisé ».
    await client.query(`UPDATE calendar_events SET sync_state = 'synced' WHERE item_id = $1 AND sync_state <> 'synced'`, [item.id]);
    return outcome;
  }
  await recomputeOccurrences(client, item.id, object.ics, now);
  return outcome === "unchanged" ? "updated" : outcome;
}

/** L'objet n'existe plus chez la source : l'événement est archivé (ses liens et son historique restent). */
export async function removeLocalCopy(client: PoolClient, itemId: string, actor: Actor): Promise<void> {
  await archiveExternalItem(client, itemId, actor);
  await client.query(`DELETE FROM calendar_events WHERE item_id = $1`, [itemId]);
}

// ── Changements faits dans SYLAS ─────────────────────────────────────────

const timeOrNull = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM")
  .nullish();
const dateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");

export const eventInputSchema = z.object({
  calendarId: z.uuid().nullish(),
  /** Sans calendrier choisi : de préférence un calendrier de ce contexte. */
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
  title: z.string().trim().min(1).max(500),
  notes: z.string().trim().max(5000).nullish(),
  location: z.string().trim().max(500).nullish(),
  allDay: z.boolean().default(false),
  startDate: dateSchema,
  startTime: timeOrNull,
  endDate: dateSchema.nullish(),
  endTime: timeOrNull,
  /** Durée par défaut d'un événement sans heure de fin (glisser une tâche : sa durée estimée). */
  durationMinutes: z.number().int().min(5).max(1440).nullish(),
  /**
   * Personnes du carnet que ce rendez-vous concerne (créé depuis une fiche contact, plan unique 03) : un lien
   * « Concerne » dans SYLAS, jamais un invité du fichier ICS — aucune invitation ne part.
   */
  peopleIds: z.array(z.uuid()).max(20).default([]),
});

export const eventPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(500).optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    location: z.string().trim().max(500).nullable().optional(),
    allDay: z.boolean().optional(),
    startDate: dateSchema.optional(),
    startTime: timeOrNull,
    endDate: dateSchema.nullish(),
    endTime: timeOrNull,
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

/** Début et fin (instants) à partir de dates et heures locales saisies à Bruxelles. */
export function resolveSpan(input: {
  allDay: boolean;
  startDate: string;
  startTime?: string | null;
  endDate?: string | null;
  endTime?: string | null;
  durationMinutes?: number | null;
}): Pick<EventFields, "start" | "end" | "allDay"> {
  if (input.allDay) {
    const last = input.endDate && input.endDate > input.startDate ? input.endDate : input.startDate;
    return { allDay: true, start: startOfLocalDay(input.startDate), end: startOfLocalDay(addDays(last, 1)) };
  }
  if (!input.startTime) throw new AppError("INVALID_INPUT", "indique l'heure de début (ou coche « journée entière »)");
  const start = zonedTimeToInstant(input.startDate, input.startTime);
  const end = input.endTime
    ? zonedTimeToInstant(input.endDate ?? input.startDate, input.endTime)
    : new Date(start.getTime() + (input.durationMinutes ?? 60) * 60_000);
  if (end <= start) throw new AppError("INVALID_INPUT", "la fin doit être après le début");
  return { allDay: false, start, end };
}

type OutboxTarget = { item_id: string; connector_id: string; remote_url: string; href: string; etag: string | null };

/**
 * Met un changement en boîte d'envoi. Une seule opération attend par
 * événement : plusieurs modifications avant l'envoi n'en font qu'une.
 */
async function queueChange(
  client: PoolClient,
  event: OutboxTarget,
  operation: "create" | "update" | "delete",
  ics: string | null,
  actor: Actor,
) {
  const pending = (
    await client.query<{ id: string; operation: "create" | "update" | "delete" }>(
      `SELECT id::text, operation FROM calendar_outbox WHERE event_item_id = $1 AND status = 'pending' FOR UPDATE`,
      [event.item_id],
    )
  ).rows[0];
  if (!pending) {
    await client.query(
      `INSERT INTO calendar_outbox (event_item_id, connector_id, operation, calendar_url, href, ics, base_etag)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [event.item_id, event.connector_id, operation, event.remote_url, event.href, ics, event.etag],
    );
  } else if (pending.operation === "delete") {
    throw new AppError("CONFLICT", "la suppression de cet événement est déjà en cours d'envoi");
  } else {
    // create + update = create (avec le nouveau contenu) ; update + update = update ; update + delete = delete.
    const merged = pending.operation === "create" ? "create" : operation;
    await client.query(
      `UPDATE calendar_outbox SET operation = $2, ics = $3, attempts = 0, next_attempt_at = now(), last_error = NULL WHERE id = $1`,
      [pending.id, merged, merged === "delete" ? null : ics],
    );
  }
  await emitEvent(client, { type: "calendar.change_queued", actor, itemId: event.item_id, payload: { operation } });
}

/** Crée un événement dans un calendrier modifiable ; il part vers Apple Calendar au prochain passage du worker. */
export async function createLocalEvent(
  db: Queryable,
  input: z.input<typeof eventInputSchema>,
  actor: Actor,
  now = new Date(),
): Promise<CalendarEvent> {
  const data = eventInputSchema.parse(input);
  const span = resolveSpan(data);
  return withTransaction(db, async (client) => {
    const calendar = await writableCalendarFor(client, data.calendarId, data.contextId);
    const uid = `${randomUUID()}@sylas`;
    const href = new URL(`${uid.replace("@", "-")}.ics`, calendar.remoteUrl).href;
    const ics = buildEventObject(
      uid,
      { summary: data.title, description: data.notes ?? null, location: data.location ?? null, ...span },
      now,
    );
    const item = await createItem(
      client,
      {
        kind: "event",
        title: data.title,
        summary: data.notes ?? null,
        contextId: calendar.contextId,
        source: calendar.connectorId,
        externalId: href,
        occurredAt: span.start,
      },
      actor,
    );
    await client.query(
      `INSERT INTO calendar_events (item_id, calendar_id, href, uid, etag, ics, starts_at, ends_at, all_day, location, recurring, status, sync_state)
       VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9, false, 'confirmed', 'pending_create')`,
      [item.id, calendar.id, href, uid, ics, span.start, span.end, span.allDay, data.location ?? null],
    );
    await recomputeOccurrences(client, item.id, ics, now);
    await queueChange(
      client,
      { item_id: item.id, connector_id: calendar.connectorId, remote_url: calendar.remoteUrl, href, etag: null },
      "create",
      ics,
      actor,
    );
    for (const personId of new Set(data.peopleIds)) {
      const isPerson = (await client.query(`SELECT 1 FROM items WHERE id = $1 AND kind = 'person' AND archived_at IS NULL`, [personId]))
        .rowCount;
      if (!isPerson) throw new AppError("INVALID_INPUT", "personne introuvable");
      await linkItems(client, { fromItemId: item.id, toItemId: personId, relation: "involves" }, actor);
    }
    // Une casquette choisie (depuis une fiche contact, plan unique 03, ou l'aperçu de la capture, plan unique 09) est
    // un choix d'Alex : elle prime sur celle du calendrier où l'événement atterrit faute de calendrier à ce nom.
    if (data.contextId && data.contextId !== calendar.contextId) {
      const known = (await client.query(`SELECT 1 FROM contexts WHERE id = $1 AND archived_at IS NULL`, [data.contextId])).rowCount;
      if (known) {
        await client.query(`UPDATE items SET context_id = $2 WHERE id = $1`, [item.id, data.contextId]);
        await emitEvent(client, {
          type: "calendar.event_classified",
          actor,
          itemId: item.id,
          payload: { contextId: data.contextId, via: "manual" },
        });
      }
    }
    return (await getCalendarEvent(client, item.id))!;
  });
}

async function lockEvent(client: PoolClient, id: string): Promise<EventRecord> {
  const row = (await client.query<EventRecord>(`${SELECT_EVENT} WHERE e.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF e`, [id]))
    .rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  if (!row.writable || !row.sync_enabled || row.removed_at)
    throw new AppError("FORBIDDEN", "ce calendrier est en lecture seule dans SYLAS");
  if (row.sync_state === "pending_delete") throw new AppError("CONFLICT", "la suppression de cet événement est déjà en cours d'envoi");
  return row;
}

export async function updateLocalEvent(
  db: Queryable,
  id: string,
  patch: z.input<typeof eventPatchSchema>,
  actor: Actor,
  now = new Date(),
): Promise<CalendarEvent> {
  const data = eventPatchSchema.parse(patch);
  return withTransaction(db, async (client) => {
    const current = await lockEvent(client, id);
    const timing =
      data.allDay !== undefined ||
      data.startDate !== undefined ||
      data.startTime !== undefined ||
      data.endDate !== undefined ||
      data.endTime !== undefined;
    if (timing && current.recurring) {
      throw new AppError(
        "INVALID_INPUT",
        "série récurrente : change ses horaires dans Apple Calendar (SYLAS modifie son titre, son lieu et ses notes)",
      );
    }
    const fields: Partial<EventFields> = {};
    const changed: string[] = [];
    if (data.title !== undefined && data.title !== current.title) {
      fields.summary = data.title;
      changed.push("title");
    }
    if (data.notes !== undefined && (data.notes || null) !== current.notes) {
      fields.description = data.notes || null;
      changed.push("summary");
    }
    if (data.location !== undefined && (data.location || null) !== current.location) {
      fields.location = data.location || null;
      changed.push("location");
    }
    let span: Pick<EventFields, "start" | "end" | "allDay"> | undefined;
    if (timing) {
      const allDay = data.allDay ?? current.all_day;
      const lastDay = current.all_day ? addDays(localDate(current.ends_at), -1) : localDate(current.ends_at);
      span = resolveSpan({
        allDay,
        startDate: data.startDate ?? localDate(current.starts_at),
        startTime: data.startTime === undefined ? (current.all_day ? "09:00" : localTime(current.starts_at)) : data.startTime,
        endDate: data.endDate === undefined ? lastDay : data.endDate,
        endTime: data.endTime === undefined ? (current.all_day ? "10:00" : localTime(current.ends_at)) : data.endTime,
      });
      if (
        span.start.getTime() !== current.starts_at.getTime() ||
        span.end.getTime() !== current.ends_at.getTime() ||
        span.allDay !== current.all_day
      ) {
        Object.assign(fields, span);
        changed.push("start", "end");
      } else {
        span = undefined;
      }
    }
    if (!changed.length) return toEvent(current);

    const ics = patchEventObject(current.ics, fields, now);
    await updateItem(client, id, { title: fields.summary, summary: fields.description, occurredAt: span?.start }, actor, { emit: false });
    await client.query(
      `UPDATE calendar_events SET ics = $2, starts_at = $3, ends_at = $4, all_day = $5, location = $6,
              sync_state = CASE WHEN sync_state = 'pending_create' THEN 'pending_create' ELSE 'pending_update' END
        WHERE item_id = $1`,
      [
        id,
        ics,
        span?.start ?? current.starts_at,
        span?.end ?? current.ends_at,
        span?.allDay ?? current.all_day,
        fields.location === undefined ? current.location : fields.location,
      ],
    );
    await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
    await recomputeOccurrences(client, id, ics, now);
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: changed } });
    await queueChange(client, current, current.sync_state === "pending_create" ? "create" : "update", ics, actor);
    return (await getCalendarEvent(client, id))!;
  });
}

/** Supprime un événement : tout de suite dans SYLAS, puis dans Apple Calendar (série entière si récurrent). */
export async function deleteLocalEvent(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const current = await lockEvent(client, id);
    if (current.sync_state === "pending_create") {
      // Jamais envoyé : on l'oublie simplement, rien à supprimer chez iCloud.
      await client.query(`DELETE FROM calendar_outbox WHERE event_item_id = $1 AND status = 'pending'`, [id]);
      await removeLocalCopy(client, id, actor);
      return;
    }
    await client.query(`UPDATE calendar_events SET sync_state = 'pending_delete' WHERE item_id = $1`, [id]);
    await queueChange(client, current, "delete", null, actor);
  });
}

export const occurrenceDeleteSchema = z.object({
  /** Début de l'occurrence (instant ISO), tel que l'agenda l'affiche. */
  occurrence: z.coerce.date(),
  scope: z.enum(["this", "following", "all"]),
});

/**
 * Supprime une date d'une série répétée, cette date et les suivantes, ou
 * toute la série. Dans SYLAS tout de suite, puis dans Apple Calendar (la
 * série est modifiée : EXDATE ou UNTIL). Couper « à partir de » la première
 * date revient à supprimer la série.
 */
export async function deleteOccurrence(
  db: Queryable,
  id: string,
  input: z.input<typeof occurrenceDeleteSchema>,
  actor: Actor,
  now = new Date(),
): Promise<{ deleted: "occurrence" | "following" | "series" }> {
  const data = occurrenceDeleteSchema.parse(input);
  return withTransaction(db, async (client) => {
    const current = await lockEvent(client, id);
    if (!current.recurring) throw new AppError("INVALID_INPUT", "cet événement n'est pas répété : « Supprimer » suffit");
    if (data.scope === "all") {
      await deleteLocalEvent(client, id, actor);
      return { deleted: "series" as const };
    }
    let ics: string | null;
    try {
      ics = cutSeries(current.ics, data.occurrence, data.scope, now);
    } catch {
      throw new AppError("INVALID_INPUT", "cette date ne fait pas partie de la série");
    }
    if (ics === null) {
      await deleteLocalEvent(client, id, actor);
      return { deleted: "series" as const };
    }
    await client.query(
      `UPDATE calendar_events SET ics = $2,
              sync_state = CASE WHEN sync_state = 'pending_create' THEN 'pending_create' ELSE 'pending_update' END
        WHERE item_id = $1`,
      [id, ics],
    );
    await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
    await recomputeOccurrences(client, id, ics, now);
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: ["recurrence"] } });
    await queueChange(client, current, current.sync_state === "pending_create" ? "create" : "update", ics, actor);
    return { deleted: data.scope === "this" ? ("occurrence" as const) : ("following" as const) };
  });
}

/** Les prochaines dates d'une série (à partir de `from`), pour choisir celle à supprimer. */
export async function eventOccurrences(db: Queryable, id: string, from: Date, limit = 60): Promise<{ start: Date; end: Date }[]> {
  return (
    await db.query<{ start: Date; end: Date }>(
      `SELECT starts_at AS start, ends_at AS "end" FROM calendar_occurrences
        WHERE event_item_id = $1 AND ends_at >= $2 ORDER BY starts_at LIMIT $3`,
      [id, from, limit],
    )
  ).rows;
}

// ── Conflits avec Apple Calendar ─────────────────────────────────────────

/** Une version d'un événement, telle que l'écran la compare. */
export type ConflictVersion = { title: string; location: string | null; notes: string | null; start: Date; end: Date; allDay: boolean };

/**
 * Un conflit à trancher : SYLAS a modifié (ou supprimé) l'événement pendant
 * qu'Apple Calendar le modifiait aussi. La version d'Apple Calendar a été
 * gardée ; la modification de SYLAS attend dans la boîte d'envoi, en conflit.
 */
export type EventConflict = {
  id: string;
  operation: "update" | "delete";
  at: Date;
  /** Ta modification dans SYLAS (absente pour une suppression). */
  mine: ConflictVersion | null;
  /** La version d'Apple Calendar, gardée pour l'instant. */
  theirs: ConflictVersion;
};

const versionOf = (ics: string): ConflictVersion => {
  const e = parseEventObject(ics);
  return { title: e.summary, location: e.location, notes: e.description, start: e.start, end: e.end, allDay: e.allDay };
};

/** Le conflit ouvert d'un événement (moins de 30 jours, rien modifié depuis), ou rien. */
export async function eventConflict(db: Queryable, eventId: string): Promise<EventConflict | null> {
  if (!z.uuid().safeParse(eventId).success) return null;
  const row = (
    await db.query<{ id: string; operation: "update" | "delete"; ics: string | null; processed_at: Date; current: string }>(
      `SELECT o.id::text, o.operation, o.ics, o.processed_at, e.ics AS current
         FROM calendar_outbox o JOIN calendar_events e ON e.item_id = o.event_item_id JOIN items i ON i.id = e.item_id
        WHERE o.event_item_id = $1 AND o.status = 'conflict' AND o.last_error = 'modified_remotely'
          AND o.operation IN ('update', 'delete') AND o.processed_at > now() - interval '30 days' AND i.archived_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM calendar_outbox n WHERE n.event_item_id = o.event_item_id AND n.id > o.id)
        ORDER BY o.id DESC LIMIT 1`,
      [eventId],
    )
  ).rows[0];
  if (!row) return null;
  return {
    id: row.id,
    operation: row.operation,
    at: row.processed_at,
    mine: row.ics ? versionOf(row.ics) : null,
    theirs: versionOf(row.current),
  };
}

export const conflictChoiceSchema = z.object({ conflictId: z.string().regex(/^\d{1,18}$/), choice: z.enum(["theirs", "mine"]) });

/**
 * Tranche un conflit. « theirs » : on garde Apple Calendar (rien ne part).
 * « mine » : la modification de SYLAS est reprise par-dessus la version
 * d'Apple Calendar (titre, lieu, notes, et l'horaire d'un événement simple)
 * et repart vers Apple Calendar ; une suppression est refaite.
 */
export async function resolveConflict(
  db: Queryable,
  eventId: string,
  input: z.input<typeof conflictChoiceSchema>,
  actor: Actor,
  now = new Date(),
): Promise<void> {
  const data = conflictChoiceSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ operation: "update" | "delete"; ics: string | null }>(
        `SELECT operation, ics FROM calendar_outbox
          WHERE id = $1 AND event_item_id = $2 AND status = 'conflict' AND last_error = 'modified_remotely'
            AND NOT EXISTS (SELECT 1 FROM calendar_outbox n WHERE n.event_item_id = $2 AND n.id > calendar_outbox.id)
          FOR UPDATE`,
        [data.conflictId, eventId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "ce conflit est déjà réglé (ou l'événement a changé depuis)");
    await client.query(`UPDATE calendar_outbox SET status = 'done', last_error = $2 WHERE id = $1`, [
      data.conflictId,
      data.choice === "theirs" ? "resolved_theirs" : "resolved_mine",
    ]);
    if (data.choice === "mine") {
      if (row.operation === "delete") {
        await deleteLocalEvent(client, eventId, actor);
      } else {
        const current = await lockEvent(client, eventId);
        const mine = parseEventObject(row.ics!);
        // L'horaire d'une série ne se change pas depuis SYLAS (ses exceptions en dépendent) : titre, lieu et notes seulement.
        const timing = !current.recurring && !mine.recurring ? { start: mine.start, end: mine.end, allDay: mine.allDay } : {};
        const ics = patchEventObject(
          current.ics,
          { summary: mine.summary, location: mine.location, description: mine.description, ...timing },
          now,
        );
        const span = parseEventObject(ics);
        await updateItem(client, eventId, { title: span.summary, summary: span.description, occurredAt: span.start }, actor, {
          emit: false,
        });
        await client.query(
          `UPDATE calendar_events SET ics = $2, starts_at = $3, ends_at = $4, all_day = $5, location = $6, sync_state = 'pending_update'
            WHERE item_id = $1`,
          [eventId, ics, span.start, span.end, span.allDay, span.location],
        );
        await recomputeOccurrences(client, eventId, ics, now);
        await emitEvent(client, { type: "item.updated", actor, itemId: eventId, payload: { fields: ["conflict"] } });
        await queueChange(client, current, "update", ics, actor);
      }
    }
    await audit(client, {
      actor,
      action: "calendar.conflict_resolved",
      target: eventId,
      details: { choice: data.choice, operation: row.operation },
    });
  });
}

// ── Lectures pour les écrans et les automatisations ──────────────────────

export type OccurrenceView = {
  eventId: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  status: CalendarEvent["status"];
  syncState: CalendarEvent["syncState"];
  recurring: boolean;
  /** Le calendrier d'origine : la page Agenda sait en masquer un (filtre par calendrier). */
  calendarId: string;
  calendarName: string;
  /** Le calendrier accepte les modifications (plan unique 14 : seuls ceux-là se déplacent à la souris). */
  writable: boolean;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
};

/** Occurrences qui touchent l'intervalle [start, end[ (vue semaine, cockpit). */
export async function listOccurrences(db: Queryable, start: Date, end: Date): Promise<OccurrenceView[]> {
  const rows = await db.query<{
    event_id: string;
    title: string;
    starts_at: Date;
    ends_at: Date;
    all_day: boolean;
    location: string | null;
    status: CalendarEvent["status"];
    sync_state: CalendarEvent["syncState"];
    recurring: boolean;
    calendar_id: string;
    calendar_name: string;
    writable: boolean;
    context_id: string | null;
    context_label: string | null;
    context_color: string | null;
  }>(
    `SELECT o.event_item_id AS event_id, coalesce(o.title, i.title) AS title, o.starts_at, o.ends_at, o.all_day, e.location, e.status,
            e.sync_state, e.recurring, cal.id AS calendar_id, cal.display_name AS calendar_name, cal.writable, i.context_id, ctx.label AS context_label, ctx.color AS context_color
       FROM calendar_occurrences o
       JOIN calendar_events e ON e.item_id = o.event_item_id
       JOIN items i ON i.id = e.item_id
       JOIN calendars cal ON cal.id = e.calendar_id
       LEFT JOIN contexts ctx ON ctx.id = i.context_id
      WHERE o.starts_at < $2 AND (o.ends_at > $1 OR (o.ends_at = o.starts_at AND o.starts_at >= $1))
        AND i.archived_at IS NULL AND cal.sync_enabled AND cal.removed_at IS NULL AND e.sync_state <> 'pending_delete'
      ORDER BY o.all_day DESC, o.starts_at, title`,
    [start, end],
  );
  return rows.rows.map((r) => ({
    eventId: r.event_id,
    title: r.title,
    start: r.starts_at,
    end: r.ends_at,
    allDay: r.all_day,
    location: r.location,
    status: r.status,
    syncState: r.sync_state,
    recurring: r.recurring,
    calendarId: r.calendar_id,
    calendarName: r.calendar_name,
    writable: r.writable,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
  }));
}

/** Occurrences qui COMMENCENT dans [from, to[ (modèles de préparation et de suivi). */
export async function listStartingOccurrences(
  db: Queryable,
  from: Date,
  to: Date,
): Promise<{ eventItemId: string; title: string; contextId: string | null; startsAt: Date; cancelled: boolean }[]> {
  const rows = await db.query<{ event_item_id: string; title: string; context_id: string | null; starts_at: Date; status: string }>(
    `SELECT o.event_item_id, coalesce(o.title, i.title) AS title, i.context_id, o.starts_at, e.status
       FROM calendar_occurrences o
       JOIN calendar_events e ON e.item_id = o.event_item_id
       JOIN items i ON i.id = e.item_id
       JOIN calendars cal ON cal.id = e.calendar_id
      WHERE o.starts_at >= $1 AND o.starts_at < $2
        AND i.archived_at IS NULL AND cal.sync_enabled AND cal.removed_at IS NULL AND e.sync_state <> 'pending_delete'
      ORDER BY o.starts_at`,
    [from, to],
  );
  return rows.rows.map((r) => ({
    eventItemId: r.event_item_id,
    title: r.title,
    contextId: r.context_id,
    startsAt: r.starts_at,
    cancelled: r.status === "cancelled",
  }));
}

/**
 * Invités des rendez-vous qui commencent dans [from, to[ : fonction publique
 * de l'agenda pour l'historique des échanges du CRM (lot 3). Une ligne par
 * occurrence, avec les adresses de l'objet (jamais son titre ni ses notes).
 */
export async function listEventParticipants(
  db: Queryable,
  from: Date,
  to: Date,
): Promise<{ eventItemId: string; start: Date; emails: string[] }[]> {
  const rows = await db.query<{ event_item_id: string; starts_at: Date; ics: string }>(
    `SELECT o.event_item_id, o.starts_at, e.ics
       FROM calendar_occurrences o
       JOIN calendar_events e ON e.item_id = o.event_item_id
       JOIN items i ON i.id = e.item_id
       JOIN calendars cal ON cal.id = e.calendar_id
      WHERE o.starts_at >= $1 AND o.starts_at < $2 AND e.status <> 'cancelled'
        AND i.archived_at IS NULL AND cal.sync_enabled AND cal.removed_at IS NULL AND e.sync_state <> 'pending_delete'
        AND e.ics ILIKE '%mailto:%'
      ORDER BY o.starts_at`,
    [from, to],
  );
  const emailsByEvent = new Map<string, string[]>();
  const out: { eventItemId: string; start: Date; emails: string[] }[] = [];
  for (const row of rows.rows) {
    let emails = emailsByEvent.get(row.event_item_id);
    if (!emails) {
      try {
        emails = eventParticipantEmails(row.ics);
      } catch {
        emails = [];
      }
      emailsByEvent.set(row.event_item_id, emails);
    }
    if (emails.length) out.push({ eventItemId: row.event_item_id, start: row.starts_at, emails });
  }
  return out;
}

/** Prolonge la fenêtre des occurrences des séries récurrentes (tâche quotidienne du worker). */
export async function extendOccurrenceWindows(db: Queryable, now = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + (OCCURRENCE_FUTURE_DAYS - 30) * 86_400_000);
  const due = await db.query<{ item_id: string; ics: string }>(
    `SELECT e.item_id, e.ics FROM calendar_events e JOIN items i ON i.id = e.item_id
      WHERE e.recurring AND i.archived_at IS NULL AND (e.occurrences_until IS NULL OR e.occurrences_until < $1)`,
    [horizon],
  );
  for (const row of due.rows) {
    await withTransaction(db, (client) => recomputeOccurrences(client, row.item_id, row.ics, now));
  }
  return due.rows.length;
}

/**
 * Ce qui occupe déjà un moment (17 décembre) : les rendez-vous qui chevauchent
 * [start, end[, pour prévenir avant de poser une tâche par-dessus. Les
 * événements annulés ne comptent pas ; ceux de la journée entière sont rendus
 * à part (ils n'empêchent pas une heure précise, mais se signalent).
 */
export async function busyBetween(
  db: Queryable,
  start: Date,
  end: Date,
): Promise<{ timed: { eventId: string; title: string; start: Date; end: Date }[]; allDay: string[] }> {
  const occurrences = (await listOccurrences(db, start, end)).filter((o) => o.status !== "cancelled" && o.start < end && o.end > start);
  return {
    timed: occurrences.filter((o) => !o.allDay).map((o) => ({ eventId: o.eventId, title: o.title, start: o.start, end: o.end })),
    allDay: occurrences.filter((o) => o.allDay).map((o) => o.title),
  };
}

/**
 * Ce que l'invitation d'un événement dit en plus (plan unique 19, fenêtre « Visio ») : ses rappels,
 * en minutes avant, et les adresses invitées (organisateur compris). Lecture seule.
 */
export async function eventInvitation(db: Queryable, id: string): Promise<{ reminders: number[]; invited: string[] } | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<{ ics: string }>(`SELECT ics FROM calendar_events WHERE item_id = $1`, [id])).rows[0];
  if (!row) return null;
  return { reminders: eventReminderMinutes(row.ics), invited: eventParticipantEmails(row.ics) };
}

/**
 * L'empreinte de ce que dit un événement maintenant : un écran qui propose un changement la garde, et la modification
 * est refusée si l'événement a bougé entre-temps. Dans une transaction, `lock` retient l'événement jusqu'à la fin.
 */
export async function eventVersion(db: Queryable, id: string, options: { lock?: boolean } = {}): Promise<string | null> {
  const row = (
    await db.query<{ ics: string }>(`SELECT ics FROM calendar_events WHERE item_id = $1 ${options.lock ? "FOR UPDATE" : ""}`, [id])
  ).rows[0];
  return row ? contentHash(row.ics) : null;
}

/**
 * La prochaine date d'un rendez-vous dont le titre contient un mot entier (page Courses : « courses »).
 * Lecture seule ; un rendez-vous annulé ou d'un calendrier coupé ne compte pas.
 */
export async function nextOccurrenceTitled(
  db: Queryable,
  word: string,
  from: Date,
  to: Date,
): Promise<{ eventId: string; title: string; start: Date; allDay: boolean; recurring: boolean } | null> {
  const row = (
    await db.query<{ event_id: string; title: string; starts_at: Date; all_day: boolean; recurring: boolean }>(
      `SELECT o.event_item_id AS event_id, coalesce(o.title, i.title) AS title, o.starts_at, o.all_day, e.recurring
         FROM calendar_occurrences o
         JOIN calendar_events e ON e.item_id = o.event_item_id
         JOIN items i ON i.id = e.item_id
         JOIN calendars cal ON cal.id = e.calendar_id
        WHERE o.starts_at >= $1 AND o.starts_at < $2
          AND coalesce(o.title, i.title) ~* ('\\m' || $3 || '\\M')
          AND i.archived_at IS NULL AND cal.sync_enabled AND cal.removed_at IS NULL
          AND e.status <> 'cancelled' AND e.sync_state <> 'pending_delete'
        ORDER BY o.starts_at
        LIMIT 1`,
      // Le mot est fixé par le code ; échappé quand même, pour qu'il reste un mot et pas une expression.
      [from, to, word.replace(/[^\p{L}\p{N}]/gu, "")],
    )
  ).rows[0];
  return row ? { eventId: row.event_id, title: row.title, start: row.starts_at, allDay: row.all_day, recurring: row.recurring } : null;
}
