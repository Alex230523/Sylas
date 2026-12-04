import { z } from "zod";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { zonedTimeToInstant, addDays } from "../../lib/time";
import { playbackBatchSchema, type PlaybackEvent, type PlaybackReceipt } from "../../../packages/contrat-sylas/streameo";
import { isLive, isResumable, safeMediaUrl, type MediaKind } from "./format";

/**
 * Streameo dans SYLAS (lot 9, ADR 0035) : les événements de lecture envoyés
 * par Streameo (contrat Streameo v1, jeton de portée « streameo ») deviennent
 * profils, reprise de lecture et historique.
 *
 * - idempotent : un événement déjà reçu (même identifiant) est ignoré ;
 * - dans l'ordre : un lot est traité par date, et une position plus ancienne
 *   que la dernière connue ne recule jamais la lecture ;
 * - `media.playback_started` (« en direct » ou non) réveille la règle
 *   « Soirée Streameo » ; `media.playback_finished` compte pour l'historique
 *   et les trophées. Aucun titre dans les événements : seulement le type de vidéo.
 */
export type MediaWatch = {
  id: string;
  profileId: string;
  profileName: string;
  mediaId: string;
  kind: MediaKind;
  title: string;
  seriesTitle: string | null;
  season: number | null;
  episode: number | null;
  year: number | null;
  durationSeconds: number | null;
  positionSeconds: number;
  url: string | null;
  status: "watching" | "finished";
  firstStartedAt: Date;
  lastEventAt: Date;
  finishedAt: Date | null;
  finishCount: number;
};

type Row = {
  id: string;
  profile_id: string;
  profile_name: string;
  media_id: string;
  kind: MediaKind;
  title: string;
  series_title: string | null;
  season: number | null;
  episode: number | null;
  year: number | null;
  duration_seconds: number | null;
  position_seconds: number;
  url: string | null;
  status: "watching" | "finished";
  first_started_at: Date;
  last_event_at: Date;
  finished_at: Date | null;
  finish_count: number;
};

const SELECT = `SELECT w.id, w.profile_id, p.name AS profile_name, w.media_id, w.kind, w.title, w.series_title, w.season, w.episode, w.year,
  w.duration_seconds, w.position_seconds, w.url, w.status, w.first_started_at, w.last_event_at, w.finished_at, w.finish_count
  FROM media_watch w JOIN media_profiles p ON p.id = w.profile_id`;

function toWatch(r: Row): MediaWatch {
  return {
    id: r.id,
    profileId: r.profile_id,
    profileName: r.profile_name,
    mediaId: r.media_id,
    kind: r.kind,
    title: r.title,
    seriesTitle: r.series_title,
    season: r.season,
    episode: r.episode,
    year: r.year,
    durationSeconds: r.duration_seconds,
    positionSeconds: r.position_seconds,
    url: r.url,
    status: r.status,
    firstStartedAt: r.first_started_at,
    lastEventAt: r.last_event_at,
    finishedAt: r.finished_at,
    finishCount: r.finish_count,
  };
}

/** Reçoit un lot d'événements de Streameo (déjà authentifié par le jeton). */
export async function ingestPlayback(pool: Pool, body: unknown, actor: Actor, now = new Date()): Promise<PlaybackReceipt> {
  const parsed = playbackBatchSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError("INVALID_INPUT", `envoi hors contrat Streameo (${issue?.path.join(".") || "corps"} : ${issue?.code ?? "invalide"})`);
  }
  const events = [...parsed.data.events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return withTransaction(pool, async (client) => {
    const baseUrl = (await client.query<{ base_url: string | null }>(`SELECT base_url FROM media_settings`)).rows[0]?.base_url ?? null;
    let accepted = 0;
    let duplicates = 0;
    for (const event of events) {
      const fresh = await client.query(`INSERT INTO media_events_seen (event_id) VALUES ($1) ON CONFLICT DO NOTHING`, [event.id]);
      if (!fresh.rowCount) {
        duplicates++;
        continue;
      }
      await applyEvent(client, event, baseUrl, actor, now);
      accepted++;
    }
    // Le ménage des identifiants anciens se fait au fil des envois (contrat : rien de plus vieux que 30 jours n'est renvoyé).
    await pruneSeenEvents(client, now);
    return { ok: true as const, accepted, duplicates };
  });
}

async function applyEvent(client: Queryable, event: PlaybackEvent, baseUrl: string | null, actor: Actor, now: Date): Promise<void> {
  const at = new Date(event.at);
  const m = event.media;
  await client.query(
    `INSERT INTO media_profiles (id, name, seen_at) VALUES ($1, $2, now())
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, seen_at = now()`,
    [event.profile.id, event.profile.name],
  );
  const duration = m.durationSeconds ?? null;
  const position = Math.min(event.positionSeconds, duration ?? event.positionSeconds);
  const current = (
    await client.query<{ id: string; status: string; last_event_at: Date; finish_count: number }>(
      `SELECT id, status, last_event_at, finish_count FROM media_watch WHERE profile_id = $1 AND media_id = $2 FOR UPDATE`,
      [event.profile.id, m.id],
    )
  ).rows[0];
  const details = [
    m.kind,
    m.title,
    m.seriesTitle ?? null,
    m.season ?? null,
    m.episode ?? null,
    m.year ?? null,
    duration,
    safeMediaUrl(m.url, baseUrl),
  ];
  let watchId: string;
  let finishCount = current?.finish_count ?? 0;
  if (!current) {
    watchId = (
      await client.query<{ id: string }>(
        `INSERT INTO media_watch (profile_id, media_id, kind, title, series_title, season, episode, year, duration_seconds, url,
                                  position_seconds, status, first_started_at, last_event_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'watching', $12, $12) RETURNING id`,
        [event.profile.id, m.id, ...details, position, at],
      )
    ).rows[0]!.id;
  } else {
    watchId = current.id;
    // Toujours la fiche la plus récente (titre corrigé, durée connue) ; la position ne recule pas pour un événement ancien.
    await client.query(
      `UPDATE media_watch SET kind = $2, title = $3, series_title = $4, season = $5, episode = $6, year = $7, duration_seconds = $8,
              url = coalesce($9, url) WHERE id = $1`,
      [watchId, ...details],
    );
    if (at >= current.last_event_at) {
      // Relancer un film déjà fini : nouvelle lecture (l'historique garde la précédente).
      const restart = event.type === "started" && current.status === "finished";
      await client.query(
        `UPDATE media_watch SET position_seconds = $2, last_event_at = $3, status = CASE WHEN $4 THEN 'watching' ELSE status END WHERE id = $1`,
        [watchId, position, at, restart],
      );
    }
  }
  if (event.type === "finished") {
    const updated = (
      await client.query<{ finish_count: number }>(
        `UPDATE media_watch SET status = 'finished', finished_at = greatest(coalesce(finished_at, $2), $2), finish_count = finish_count + 1,
                position_seconds = coalesce(duration_seconds, position_seconds), last_event_at = greatest(last_event_at, $2)
          WHERE id = $1 RETURNING finish_count`,
        [watchId, at],
      )
    ).rows[0]!;
    finishCount = updated.finish_count;
    await client.query(`INSERT INTO media_finishes (watch_id, finished_at) VALUES ($1, $2)`, [watchId, at]);
    await emitEvent(client, { type: "media.playback_finished", actor, payload: { kind: m.kind, firstTime: finishCount === 1 } });
  } else if (event.type === "started") {
    await emitEvent(client, { type: "media.playback_started", actor, payload: { kind: m.kind, live: isLive(at, now) } });
  }
}

export async function listProfiles(db: Queryable): Promise<{ id: string; name: string; seenAt: Date }[]> {
  const rows = await db.query<{ id: string; name: string; seen_at: Date }>(`SELECT id, name, seen_at FROM media_profiles ORDER BY name`);
  return rows.rows.map((r) => ({ id: r.id, name: r.name, seenAt: r.seen_at }));
}

/** « Reprendre » : lectures commencées, pas finies, récentes ; la plus récente d'abord. */
export async function listResume(db: Queryable, filter: { profileId?: string } = {}, now = new Date()): Promise<MediaWatch[]> {
  const rows = await db.query<Row>(
    `${SELECT} WHERE w.status = 'watching' AND ($1::text IS NULL OR w.profile_id = $1) ORDER BY w.last_event_at DESC LIMIT 100`,
    [filter.profileId ?? null],
  );
  return rows.rows
    .map(toWatch)
    .filter((w) => isResumable(w, now))
    .slice(0, 24);
}

export type HistoryEntry = MediaWatch & { finishedOn: Date };

/** Historique : chaque visionnage fini (un film revu apparaît deux fois), le plus récent d'abord. */
export async function listHistory(db: Queryable, filter: { profileId?: string; limit?: number } = {}): Promise<HistoryEntry[]> {
  const rows = await db.query<Row & { finished_on: Date }>(
    `SELECT f.finished_at AS finished_on, s.* FROM media_finishes f
       JOIN (${SELECT}) s ON s.id = f.watch_id
      WHERE ($1::text IS NULL OR s.profile_id = $1)
      ORDER BY f.finished_at DESC LIMIT $2`,
    [filter.profileId ?? null, Math.min(Math.max(filter.limit ?? 100, 1), 500)],
  );
  return rows.rows.map((r) => ({ ...toWatch(r), finishedOn: r.finished_on }));
}

/** Films finis entre deux jours (bornes comprises, heure de Bruxelles) : récap et objectifs du Hall of Fame. */
export async function filmsFinishedBetween(db: Queryable, from: string, to: string): Promise<number> {
  const row = (
    await db.query<{ n: number }>(
      `SELECT count(DISTINCT w.media_id)::int AS n FROM media_finishes f JOIN media_watch w ON w.id = f.watch_id
        WHERE w.kind = 'movie' AND f.finished_at >= $1 AND f.finished_at < $2`,
      [zonedTimeToInstant(from), zonedTimeToInstant(addDays(to, 1))],
    )
  ).rows[0];
  return row?.n ?? 0;
}

/** Films différents finis depuis toujours (paliers de trophées), et le jour où le n-ième l'a été. */
export async function filmMilestoneDays(
  db: Queryable,
  milestones: readonly number[],
): Promise<{ count: number; reachedOn: Map<number, Date> }> {
  const rows = await db.query<{ first_finish: Date }>(
    `SELECT min(f.finished_at) AS first_finish FROM media_finishes f JOIN media_watch w ON w.id = f.watch_id
      WHERE w.kind = 'movie' GROUP BY w.media_id ORDER BY 1`,
  );
  const reachedOn = new Map<number, Date>();
  for (const m of milestones) if (rows.rows.length >= m) reachedOn.set(m, rows.rows[m - 1]!.first_finish);
  return { count: rows.rows.length, reachedOn };
}

export type MediaStats = { filmsThisYear: number; episodesThisYear: number; hoursThisYear: number; profiles: number };

export async function mediaStats(db: Queryable, year: number): Promise<MediaStats> {
  const from = zonedTimeToInstant(`${year}-01-01`);
  const to = zonedTimeToInstant(`${year + 1}-01-01`);
  const row = (
    await db.query<{ films: number; episodes: number; seconds: number }>(
      `SELECT count(DISTINCT w.media_id) FILTER (WHERE w.kind = 'movie')::int AS films,
              count(*) FILTER (WHERE w.kind = 'episode')::int AS episodes,
              coalesce(sum(w.duration_seconds), 0)::float AS seconds
         FROM media_finishes f JOIN media_watch w ON w.id = f.watch_id
        WHERE f.finished_at >= $1 AND f.finished_at < $2`,
      [from, to],
    )
  ).rows[0]!;
  const profiles = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM media_profiles`)).rows[0]!.n;
  return { filmsThisYear: row.films, episodesThisYear: row.episodes, hoursThisYear: Math.round(row.seconds / 3600), profiles };
}

/** « Oublier » une lecture (et ses visionnages) : elle sort de la reprise et de l'historique. */
export async function forgetWatch(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM media_watch WHERE id = $1`, [id]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "lecture introuvable");
    await emitEvent(client, { type: "media.watch_forgotten", actor, payload: {} });
    await audit(client, { actor, action: "media.watch_forgotten", target: id });
  });
}

// ── Réglages ─────────────────────────────────────────────────────────────

export const mediaSettingsSchema = z.object({
  baseUrl: z
    .url()
    .max(300)
    .refine((u) => /^https?:\/\//i.test(u), "adresse http(s) attendue")
    .nullable(),
});

export async function getMediaSettings(db: Queryable): Promise<{ baseUrl: string | null }> {
  return { baseUrl: (await db.query<{ base_url: string | null }>(`SELECT base_url FROM media_settings`)).rows[0]?.base_url ?? null };
}

export async function updateMediaSettings(db: Queryable, input: z.input<typeof mediaSettingsSchema>, actor: Actor): Promise<void> {
  const data = mediaSettingsSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE media_settings SET base_url = $1, updated_at = now()`, [
      data.baseUrl ? data.baseUrl.replace(/\/+$/, "") : null,
    ]);
    await audit(client, { actor, action: "media.settings_saved", details: { baseUrl: Boolean(data.baseUrl) } });
  });
}

/** Ménage : les identifiants d'événements de plus de 30 jours ne servent plus à rien (Streameo ne renvoie pas si vieux). */
export async function pruneSeenEvents(db: Queryable, now = new Date()): Promise<number> {
  const result = await db.query(`DELETE FROM media_events_seen WHERE received_at < $1::timestamptz - interval '30 days'`, [now]);
  return result.rowCount ?? 0;
}
