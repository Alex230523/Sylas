import type { Pool, PoolClient } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import type { Logger } from "../../lib/logger";
import { emitEvent } from "../../lib/events/events";
import { notify } from "../../lib/notifications/notifications";
import { syncCalendarList } from "./calendars";
import { applyRemoteObject, removeLocalCopy } from "./events";
import { eventFingerprint, parseEventObject } from "./ics";
import {
  CalendarAuthError,
  type CalendarRemote,
  type RemoteCalendarInfo,
  type RemoteObject,
  type RemoteObjectRef,
  type WriteResult,
} from "./remote";

/**
 * Synchronisation dans les deux sens (ADR 0014).
 *
 * LECTURE (`pullCalendars`, dans la transaction du runner des connecteurs) :
 * pour chaque calendrier synchronisé dont le ctag a changé, comparer la liste
 * (adresse, ETag) du serveur à la copie locale ; relire seulement ce qui a
 * changé ; archiver ce qui a disparu. Un événement qui attend l'envoi d'un
 * changement local n'est pas touché.
 *
 * ENVOI (`pushOutbox`, tâche du worker, une transaction par changement) :
 * écrire chez le serveur avec If-Match / If-None-Match. En cas de conflit
 * (l'iPhone a modifié l'événement entre-temps), la version du serveur gagne,
 * le changement de SYLAS est mis de côté et Alex reçoit une notification : rien
 * n'est jamais écrasé en silence. Il le retrouve sur la fiche de l'événement
 * et choisit la version à garder (`resolveConflict`, events.ts).
 */
export type SyncCounts = { created: number; updated: number; deleted: number; skipped: number };

const FETCH_BATCH = 50;

type CalendarRef = { id: string; connectorId: string; contextId: string | null };

/**
 * Aligne un calendrier local sur la liste d'objets du serveur. `fetch` relit
 * le contenu des objets demandés. Un objet illisible est ignoré (et compté)
 * sans bloquer le reste.
 */
export async function reconcileCalendar(
  client: PoolClient,
  calendar: CalendarRef,
  refs: RemoteObjectRef[],
  fetch: (hrefs: string[]) => Promise<RemoteObject[]>,
  actor: Actor,
  options: { logger?: Logger; now?: Date } = {},
): Promise<SyncCounts> {
  const counts: SyncCounts = { created: 0, updated: 0, deleted: 0, skipped: 0 };
  const local = await client.query<{ item_id: string; href: string; etag: string | null; sync_state: string }>(
    `SELECT item_id, href, etag, sync_state FROM calendar_events WHERE calendar_id = $1`,
    [calendar.id],
  );
  const byHref = new Map(local.rows.map((r) => [r.href, r]));
  const remoteHrefs = new Set(refs.map((r) => r.href));

  const toFetch = refs.filter((ref) => {
    const mine = byHref.get(ref.href);
    if (!mine) return true;
    // Un changement local attend son envoi : la version du serveur sera comparée à l'envoi, pas maintenant.
    if (mine.sync_state !== "synced") return false;
    return ref.etag === null || ref.etag !== mine.etag;
  });

  for (let i = 0; i < toFetch.length; i += FETCH_BATCH) {
    const objects = await fetch(toFetch.slice(i, i + FETCH_BATCH).map((r) => r.href));
    for (const object of objects) {
      await client.query("SAVEPOINT calendar_object");
      try {
        const outcome = await applyRemoteObject(client, calendar, object, actor, options.now);
        await client.query("RELEASE SAVEPOINT calendar_object");
        if (outcome === "created") counts.created++;
        else if (outcome === "updated") counts.updated++;
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT calendar_object");
        counts.skipped++;
        options.logger?.warn("objet d'agenda illisible ignoré", { calendar: calendar.id, error: (error as Error).message });
      }
    }
  }

  for (const mine of local.rows) {
    if (!remoteHrefs.has(mine.href) && mine.sync_state === "synced") {
      await removeLocalCopy(client, mine.item_id, actor);
      counts.deleted++;
    }
  }
  return counts;
}

function add(a: SyncCounts, b: SyncCounts): SyncCounts {
  return { created: a.created + b.created, updated: a.updated + b.updated, deleted: a.deleted + b.deleted, skipped: a.skipped + b.skipped };
}

/** Lecture complète d'un compte CalDAV (liste des calendriers, puis calendriers modifiés). */
export async function pullCalendars(
  client: PoolClient,
  connectorId: string,
  remote: CalendarRemote,
  options: { actor: Actor; contextId?: string | null; logger?: Logger; now?: Date },
): Promise<SyncCounts> {
  const remoteCalendars = await remote.listCalendars();
  await syncCalendarList(client, connectorId, remoteCalendars, { contextId: options.contextId, writable: true, actor: options.actor });
  const infoByUrl = new Map<string, RemoteCalendarInfo>(remoteCalendars.map((c) => [c.url, c]));
  const calendars = await client.query<{ id: string; remote_url: string; ctag: string | null; context_id: string | null }>(
    `SELECT id, remote_url, ctag, context_id FROM calendars WHERE connector_id = $1 AND sync_enabled AND removed_at IS NULL`,
    [connectorId],
  );
  let total: SyncCounts = { created: 0, updated: 0, deleted: 0, skipped: 0 };
  for (const calendar of calendars.rows) {
    const info = infoByUrl.get(calendar.remote_url);
    if (!info) continue;
    if (info.ctag && calendar.ctag === info.ctag) continue;
    const refs = await remote.listObjects(calendar.remote_url);
    const counts = await reconcileCalendar(
      client,
      { id: calendar.id, connectorId, contextId: calendar.context_id },
      refs,
      (hrefs) => remote.fetchObjects(calendar.remote_url, hrefs),
      options.actor,
      { logger: options.logger, now: options.now },
    );
    total = add(total, counts);
    await client.query(`UPDATE calendars SET ctag = $2, last_synced_at = now() WHERE id = $1`, [calendar.id, info.ctag]);
  }
  return total;
}

// ── Envoi des changements locaux ─────────────────────────────────────────

type OutboxRow = {
  id: string;
  event_item_id: string;
  operation: "create" | "update" | "delete";
  calendar_url: string;
  href: string;
  ics: string | null;
  base_etag: string | null;
  attempts: number;
};

type PushTarget = {
  item_id: string;
  title: string;
  calendar_id: string;
  connector_id: string;
  context_id: string | null;
};

export type PushOutcome = "pushed" | "conflict" | "retry" | "failed" | "skipped";

/** Au-delà, l'envoi passe « en échec » et attend un « Réessayer » d'Alex (Réglages › Agenda). */
export const MAX_PUSH_ATTEMPTS = 10;

function backoffMinutes(attempts: number): number {
  return Math.min(2 ** Math.max(attempts - 1, 0), 60);
}

/**
 * Envoie les changements en attente d'un connecteur, un par un, chacun dans
 * sa transaction. `getRemote` n'est appelé (connexion au serveur) que s'il y
 * a quelque chose à envoyer. Une erreur d'identifiants arrête tout et remonte.
 */
export async function pushOutbox(
  pool: Pool,
  connectorId: string,
  getRemote: () => Promise<CalendarRemote>,
  options: { actor: Actor; logger?: Logger; now?: () => Date; maxChanges?: number },
): Promise<Record<PushOutcome, number>> {
  const tally: Record<PushOutcome, number> = { pushed: 0, conflict: 0, retry: 0, failed: 0, skipped: 0 };
  // L'heure de référence est celle de PostgreSQL (une seule horloge pour les délais d'attente) ;
  // `options.now` ne sert qu'aux tests qui figent le temps.
  const now = options.now ?? (() => null);
  let remote: CalendarRemote | undefined;
  for (let i = 0; i < (options.maxChanges ?? 200); i++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const row = (
        await client.query<OutboxRow>(
          `SELECT id::text, event_item_id, operation, calendar_url, href, ics, base_etag, attempts FROM calendar_outbox
            WHERE connector_id = $1 AND status = 'pending' AND next_attempt_at <= coalesce($2::timestamptz, now())
            ORDER BY calendar_outbox.id LIMIT 1 FOR UPDATE SKIP LOCKED`,
          [connectorId, now()],
        )
      ).rows[0];
      if (!row) {
        await client.query("COMMIT");
        break;
      }
      try {
        remote ??= await getRemote();
      } catch (error) {
        await recordAttempt(client, row, error, options, now());
        await client.query("COMMIT");
        if (error instanceof CalendarAuthError) throw error;
        tally.retry++;
        break;
      }
      const outcome = await pushOne(client, remote, row, options, now());
      await client.query("COMMIT");
      tally[outcome]++;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  return tally;
}

async function finish(client: PoolClient, row: OutboxRow, status: "done" | "conflict", error: string | null = null) {
  await client.query(`UPDATE calendar_outbox SET status = $2, processed_at = now(), last_error = $3 WHERE id = $1`, [
    row.id,
    status,
    error,
  ]);
}

/** Échec technique (réseau, serveur) : nouvel essai plus tard, de plus en plus espacé. */
async function recordAttempt(
  client: PoolClient,
  row: OutboxRow,
  error: unknown,
  options: { actor: Actor; logger?: Logger },
  now: Date | null,
): Promise<PushOutcome> {
  const attempts = row.attempts + 1;
  const message = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 300);
  const failed = attempts >= MAX_PUSH_ATTEMPTS || error instanceof CalendarAuthError;
  await client.query(
    `UPDATE calendar_outbox
        SET attempts = $2, last_error = $3, status = $5,
            next_attempt_at = coalesce($6::timestamptz, now()) + make_interval(mins => $4)
      WHERE id = $1`,
    [row.id, attempts, message, backoffMinutes(attempts), failed && !(error instanceof CalendarAuthError) ? "failed" : "pending", now],
  );
  options.logger?.warn("envoi d'agenda en échec", { outbox: row.id, attempts, error: message });
  if (failed && !(error instanceof CalendarAuthError)) {
    await emitEvent(client, {
      type: "calendar.change_failed",
      actor: options.actor,
      itemId: row.event_item_id,
      payload: { operation: row.operation, attempts },
    });
    await notify(client, {
      level: "warning",
      title: "Agenda : un changement n'a pas pu être envoyé",
      body: `Après ${attempts} essais, Apple Calendar n'a pas accepté le changement (${message}). Réessaie depuis Réglages › Agenda.`,
      href: "/reglages/agenda",
      itemId: row.event_item_id,
      source: "agenda",
      dedupeKey: `calendar-failed:${row.id}`,
    });
    return "failed";
  }
  return "retry";
}

async function conflict(
  client: PoolClient,
  row: OutboxRow,
  target: PushTarget,
  reason: "modified_remotely" | "deleted_remotely" | "read_only",
  actor: Actor,
) {
  await finish(client, row, "conflict", reason);
  await emitEvent(client, {
    type: "calendar.change_conflicted",
    actor,
    itemId: row.event_item_id,
    payload: { operation: row.operation, reason },
  });
  const what = row.operation === "create" ? "La création" : row.operation === "update" ? "La modification" : "La suppression";
  const why =
    reason === "modified_remotely"
      ? row.operation === "create"
        ? "l'événement a été modifié dans Apple Calendar entre-temps ; la version d'Apple Calendar est gardée."
        : "l'événement a été modifié dans Apple Calendar entre-temps. La version d'Apple Calendar est gardée pour l'instant ; ta modification t'attend sur la fiche de l'événement, pour la reprendre si tu veux."
      : reason === "deleted_remotely"
        ? "l'événement a été supprimé dans Apple Calendar entre-temps."
        : "ce calendrier est en lecture seule chez iCloud ; il est désormais marqué ainsi dans SYLAS.";
  await notify(client, {
    level: "warning",
    title: `Agenda : changement non appliqué (« ${target.title.slice(0, 80)} »)`,
    body: `${what} faite dans SYLAS n'a pas été envoyée : ${why}`,
    href: reason === "deleted_remotely" ? "/agenda" : `/agenda/evenements/${row.event_item_id}`,
    itemId: row.event_item_id,
    source: "agenda",
    dedupeKey: `calendar-conflict:${row.id}`,
  });
}

async function pushOne(
  client: PoolClient,
  remote: CalendarRemote,
  row: OutboxRow,
  options: { actor: Actor; logger?: Logger },
  now: Date | null,
): Promise<PushOutcome> {
  const actor = options.actor;
  const target = (
    await client.query<PushTarget>(
      `SELECT e.item_id, i.title, e.calendar_id, cal.connector_id, cal.context_id
         FROM calendar_events e JOIN items i ON i.id = e.item_id JOIN calendars cal ON cal.id = e.calendar_id
        WHERE e.item_id = $1 FOR UPDATE OF e`,
      [row.event_item_id],
    )
  ).rows[0];
  if (!target) {
    // L'événement a disparu localement (calendrier retiré) : plus rien à envoyer.
    await finish(client, row, "done", "événement introuvable localement");
    return "skipped";
  }
  const calendar = { id: target.calendar_id, connectorId: target.connector_id, contextId: target.context_id };

  let result: WriteResult;
  try {
    result =
      row.operation === "create"
        ? await remote.createObject(row.calendar_url, row.href, row.ics!)
        : row.operation === "update"
          ? await remote.updateObject(row.href, row.ics!, row.base_etag)
          : await remote.deleteObject(row.href, row.base_etag);
  } catch (error) {
    const outcome = await recordAttempt(client, row, error, options, now);
    if (error instanceof CalendarAuthError) throw error;
    return outcome;
  }

  /** Version actuelle de l'objet chez le serveur (null s'il n'existe plus). */
  const fetchCurrent = async (): Promise<RemoteObject | null> => (await remote.fetchObjects(row.calendar_url, [row.href]))[0] ?? null;
  const pushed = async () => {
    await finish(client, row, "done");
    await emitEvent(client, { type: "calendar.change_pushed", actor, itemId: row.event_item_id, payload: { operation: row.operation } });
    return "pushed" as const;
  };

  if (result.status === "ok") {
    if (row.operation === "delete") {
      await removeLocalCopy(client, row.event_item_id, actor);
      return pushed();
    }
    if (result.etag) {
      await client.query(`UPDATE calendar_events SET etag = $2, sync_state = 'synced' WHERE item_id = $1`, [
        row.event_item_id,
        result.etag,
      ]);
    } else {
      // Le serveur n'a pas donné d'ETag (iCloud le fait parfois) : on relit l'objet tel qu'il l'a enregistré.
      const current = await fetchCurrent();
      if (current) await applyRemoteObject(client, calendar, current, actor, now ?? undefined);
      else await client.query(`UPDATE calendar_events SET sync_state = 'synced' WHERE item_id = $1`, [row.event_item_id]);
    }
    return pushed();
  }

  if (result.status === "forbidden") {
    await client.query(`UPDATE calendars SET writable = false, is_default = false WHERE id = $1`, [target.calendar_id]);
    const current = row.operation === "create" ? null : await fetchCurrent();
    if (current) await applyRemoteObject(client, calendar, current, actor, now ?? undefined);
    else await removeLocalCopy(client, row.event_item_id, actor);
    await conflict(client, row, target, "read_only", actor);
    return "conflict";
  }

  const current = await fetchCurrent();
  if (result.status === "missing" || !current) {
    // L'objet n'existe plus chez le serveur : une suppression est donc faite ; le reste est perdu.
    await removeLocalCopy(client, row.event_item_id, actor);
    if (row.operation === "delete") return pushed();
    await conflict(client, row, target, "deleted_remotely", actor);
    return "conflict";
  }

  // Précondition refusée (412) : l'objet existe et n'est pas (ou plus) dans la version attendue.
  const sameUid = parseEventObject(current.ics).uid === parseEventObject(row.ics ?? current.ics).uid;
  if (row.operation !== "delete" && sameUid && eventFingerprint(current.ics) === eventFingerprint(row.ics!)) {
    // Notre écriture était déjà passée (réponse perdue, panne avant l'enregistrement local) : rien de perdu.
    await applyRemoteObject(client, calendar, current, actor, now ?? undefined);
    return pushed();
  }
  if (row.operation === "create" && sameUid) {
    // Notre création était passée avec un contenu plus ancien : on envoie la dernière version par-dessus la nôtre.
    let second: WriteResult;
    try {
      second = await remote.updateObject(row.href, row.ics!, current.etag);
    } catch (error) {
      const outcome = await recordAttempt(client, row, error, options, now);
      if (error instanceof CalendarAuthError) throw error;
      return outcome;
    }
    if (second.status === "ok") {
      const fresh = second.etag ? null : await fetchCurrent();
      if (fresh) await applyRemoteObject(client, calendar, fresh, actor, now ?? undefined);
      else
        await client.query(`UPDATE calendar_events SET etag = $2, sync_state = 'synced' WHERE item_id = $1`, [
          row.event_item_id,
          second.etag,
        ]);
      return pushed();
    }
  }
  await applyRemoteObject(client, calendar, current, actor, now ?? undefined);
  await conflict(client, row, target, "modified_remotely", actor);
  return "conflict";
}
