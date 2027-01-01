import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { linkItems, listLinks, unlinkItems } from "../../lib/items/links";
import { localDate } from "../../lib/time";
import type { StravaArchiveActivity } from "./strava-archive";
import { fromStoredTrack, simplifyTrack, toStoredTrack, trackStats, type StoredTrack, type TrackPoint } from "./tracks";
import { saveDetail } from "./workout-detail";
import { insertWorkout } from "./workouts";

/**
 * Section Trek de Sport (17 décembre, demande d'Alex) : les randonnées avec
 * leur trace, regroupables en treks de plusieurs jours (les nuits entre deux
 * jours), et les compagnons de route (fiches de Contacts).
 *
 * La trace est chiffrée (elle dit où Alex habite et où il dort) avec un
 * contexte propre à sa séance ; elle n'est déchiffrée que pour la page Trek et,
 * depuis le 26/12/2026 (décision d'Alex), pour dire sur la fiche d'un voyage si la
 * séance a eu lieu sur place (`travel/trip-sources.ts` : un verdict, jamais une
 * coordonnée).
 */
export const TRACK_CONTEXT = (workoutId: string) => `workout_tracks.points:${workoutId}`;
/** Sports qu'on montre comme des randonnées. */
const TREK_SPORTS = ["hiking"] as const;

/** Enregistre (ou remplace) la trace d'une séance ; rend le nombre de points gardés, 0 si trop courte. */
export async function saveTrack(
  db: Queryable,
  keyring: Keyring,
  workoutId: string,
  points: readonly TrackPoint[],
  source: "strava_archive" | "apple_health" | "file",
): Promise<number> {
  const kept = simplifyTrack(points, 5, 2000);
  if (kept.length < 2) return 0;
  const enc = encryptField(keyring, JSON.stringify(toStoredTrack(kept)), TRACK_CONTEXT(workoutId));
  await db.query(
    `INSERT INTO workout_tracks (workout_item_id, points_enc, point_count, source) VALUES ($1, $2, $3, $4)
     ON CONFLICT (workout_item_id) DO UPDATE SET points_enc = EXCLUDED.points_enc, point_count = EXCLUDED.point_count, source = EXCLUDED.source`,
    [workoutId, enc, kept.length, source],
  );
  return kept.length;
}

export async function readTrack(db: Queryable, keyring: Keyring, workoutId: string): Promise<TrackPoint[] | null> {
  const row = (await db.query<{ points_enc: string }>(`SELECT points_enc FROM workout_tracks WHERE workout_item_id = $1`, [workoutId]))
    .rows[0];
  if (!row) return null;
  return fromStoredTrack(JSON.parse(decryptField(keyring, row.points_enc, TRACK_CONTEXT(workoutId))) as StoredTrack);
}

export type ArchiveImportResult = { created: number; updated: number; merged: number; tracks: number };

/**
 * Importe des activités de l'archive Strava. Rejouable : une activité déjà
 * importée est mise à jour (et reçoit sa trace si elle n'en avait pas). Une
 * randonnée déjà arrivée par Apple Santé (même sport, début à 15 minutes
 * près) n'est pas doublée : elle reçoit l'identifiant Strava, la température
 * et la trace.
 */
export async function importStravaArchive(
  db: Queryable,
  keyring: Keyring,
  entries: readonly { activity: StravaArchiveActivity; points: readonly TrackPoint[] | null }[],
  actor: Actor,
): Promise<ArchiveImportResult> {
  return withTransaction(db, async (client) => {
    const result: ArchiveImportResult = { created: 0, updated: 0, merged: 0, tracks: 0 };
    for (const { activity: a, points } of entries) {
      const stats = points && points.length >= 2 ? trackStats(points) : null;
      const distanceM = a.distanceM ?? stats?.distanceM ?? null;
      const gain = a.elevationGainM ?? stats?.elevationGainM ?? null;
      const duration = a.elapsedSeconds ?? a.movingSeconds ?? null;
      const endedAt = duration !== null ? new Date(a.startedAt.getTime() + duration * 1000) : (stats?.endedAt ?? null);
      let id = (await client.query<{ item_id: string }>(`SELECT item_id FROM workouts WHERE strava_activity_id = $1`, [a.stravaId])).rows[0]
        ?.item_id;
      if (id) {
        await client.query(
          `UPDATE workouts SET distance_m = coalesce($2, distance_m), elevation_gain_m = coalesce($3, elevation_gain_m),
                  active_kcal = coalesce($4, active_kcal), temperature_c = coalesce($5, temperature_c) WHERE item_id = $1`,
          [id, bounded(distanceM, 2_000_000), bounded(gain, 20_000), bounded(a.calories, 20_000), a.temperatureC],
        );
        result.updated++;
      } else {
        const twin = (
          await client.query<{ item_id: string }>(
            `SELECT w.item_id FROM workouts w JOIN items i ON i.id = w.item_id
              WHERE w.sport = $1 AND w.strava_activity_id IS NULL AND i.archived_at IS NULL
                AND w.started_at BETWEEN $2::timestamptz - interval '15 minutes' AND $2::timestamptz + interval '15 minutes'
              ORDER BY abs(extract(epoch FROM w.started_at - $2::timestamptz)) LIMIT 1`,
            [a.sport, a.startedAt],
          )
        ).rows[0];
        if (twin) {
          id = twin.item_id;
          await client.query(
            `UPDATE workouts SET strava_activity_id = $2, temperature_c = coalesce(temperature_c, $3),
                    elevation_gain_m = coalesce(elevation_gain_m, $4), active_kcal = coalesce(active_kcal, $5) WHERE item_id = $1`,
            [id, a.stravaId, a.temperatureC, bounded(gain, 20_000), bounded(a.calories, 20_000)],
          );
          result.merged++;
        } else {
          id = await insertWorkout(
            client,
            {
              sport: a.sport,
              activityName: a.name,
              source: "strava_archive",
              status: "done",
              startedAt: a.startedAt,
              endedAt,
              durationSeconds: bounded(duration, 172_800),
              distanceM: bounded(distanceM, 2_000_000),
              activeKcal: bounded(a.calories, 20_000),
              elevationGainM: bounded(gain, 20_000),
              indoor: false,
              equipmentId: null,
              notes: a.description,
            },
            actor,
          );
          await client.query(`UPDATE workouts SET strava_activity_id = $2, temperature_c = $3 WHERE item_id = $1`, [
            id,
            a.stravaId,
            a.temperatureC,
          ]);
          result.created++;
        }
      }
      if (points && points.length >= 2) {
        const hasTrack = (await client.query(`SELECT 1 FROM workout_tracks WHERE workout_item_id = $1`, [id])).rowCount;
        if (!hasTrack && (await saveTrack(client, keyring, id, points, "strava_archive"))) result.tracks++;
        // Allure au kilomètre et cardio (31/12/2026) : aussi au rejeu de l'archive, pour les sorties déjà importées.
        await saveDetail(client, keyring, id, points, [], "strava_archive");
      }
    }
    await emitEvent(client, { type: "sport.strava_archive_imported", actor, payload: { ...result } });
    return result;
  });
}

const bounded = (n: number | null, max: number) => (n === null || n < 0 || n > max ? null : Math.round(n));

// ── Lecture : la page Trek ───────────────────────────────────────────────

export type TrekDay = {
  workoutId: string;
  name: string;
  date: string;
  startedAt: Date;
  durationSeconds: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  kcal: number | null;
  temperatureC: number | null;
  /** Trace allégée pour la carte ([longitude, latitude]) ; vide sans trace. */
  line: [number, number][];
  /** Point le plus haut de la trace, en mètres ; null sans trace ou sans altitude. */
  maxEleM: number | null;
};

export type TrekEntry = {
  /** Le trek (plusieurs jours) ou la séance (un jour). */
  id: string;
  multiDay: boolean;
  title: string;
  notes: string | null;
  firstDay: string;
  lastDay: string;
  days: TrekDay[];
  /** Nuits passées dehors : les soirs entre deux jours du trek. */
  nights: number;
  companions: { id: string; name: string }[];
  distanceM: number;
  elevationGainM: number;
  kcal: number;
  durationSeconds: number;
  /** Point le plus haut du trek ; null si aucune trace ne porte d'altitude. */
  maxEleM: number | null;
};

type DayRow = {
  item_id: string;
  title: string;
  activity_name: string;
  started_at: Date;
  duration_seconds: number | null;
  distance_m: number | null;
  elevation_gain_m: number | null;
  active_kcal: number | null;
  temperature_c: string | null;
  points_enc: string | null;
  trek_item_id: string | null;
  position: number | null;
  trek_title: string | null;
  trek_notes: string | null;
};

/** Le plus haut de plusieurs altitudes ; null si aucune n'est connue. */
export function highest(values: readonly (number | null)[]): number | null {
  let max: number | null = null;
  for (const v of values) if (v !== null && (max === null || v > max)) max = v;
  return max;
}

/**
 * Trace pour la carte d'ensemble (400 points au plus, la forme à 15 m près) et
 * son point le plus haut, lu sur la trace gardée entière : l'allègement pour la
 * carte pourrait retirer le sommet.
 */
function mapTrack(keyring: Keyring, workoutId: string, enc: string | null): { line: [number, number][]; maxEleM: number | null } {
  if (!enc) return { line: [], maxEleM: null };
  try {
    const points = fromStoredTrack(JSON.parse(decryptField(keyring, enc, TRACK_CONTEXT(workoutId))) as StoredTrack);
    return { line: simplifyTrack(points, 15, 400).map((p) => [p.lon, p.lat]), maxEleM: highest(points.map((p) => p.ele)) };
  } catch {
    // Une trace illisible (clé retirée) ne doit pas faire tomber la page.
    return { line: [], maxEleM: null };
  }
}

export async function listTreks(db: Queryable, keyring: Keyring): Promise<TrekEntry[]> {
  const rows = (
    await db.query<DayRow>(
      `SELECT w.item_id, i.title, w.activity_name, w.started_at, w.duration_seconds, w.distance_m, w.elevation_gain_m, w.active_kcal,
              w.temperature_c::text, t.points_enc, d.trek_item_id, d.position, ti.title AS trek_title, ti.summary AS trek_notes
         FROM workouts w
         JOIN items i ON i.id = w.item_id
         LEFT JOIN workout_tracks t ON t.workout_item_id = w.item_id
         LEFT JOIN trek_days d ON d.workout_item_id = w.item_id
         LEFT JOIN items ti ON ti.id = d.trek_item_id
        WHERE i.archived_at IS NULL AND w.status = 'done' AND (w.sport = ANY($1::text[]) OR d.trek_item_id IS NOT NULL)
        ORDER BY w.started_at`,
      [[...TREK_SPORTS]],
    )
  ).rows;
  const groups = new Map<string, { rows: DayRow[]; multi: boolean }>();
  for (const r of rows) {
    const key = r.trek_item_id ?? r.item_id;
    const group = groups.get(key) ?? { rows: [], multi: r.trek_item_id !== null };
    group.rows.push(r);
    groups.set(key, group);
  }
  const companions = await companionsOf(db, [...groups.keys()]);
  const entries: TrekEntry[] = [];
  for (const [id, group] of groups) {
    const days = group.rows
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.started_at.getTime() - b.started_at.getTime())
      .map((r): TrekDay => ({
        workoutId: r.item_id,
        name: hikeTitle(r.activity_name),
        date: localDate(r.started_at),
        startedAt: r.started_at,
        durationSeconds: r.duration_seconds,
        distanceM: r.distance_m,
        elevationGainM: r.elevation_gain_m,
        kcal: r.active_kcal,
        temperatureC: r.temperature_c === null ? null : Number(r.temperature_c),
        ...mapTrack(keyring, r.item_id, r.points_enc),
      }));
    const first = group.rows[0]!;
    const sum = (f: (d: TrekDay) => number | null) => days.reduce((total, d) => total + (f(d) ?? 0), 0);
    entries.push({
      id,
      multiDay: group.multi,
      title: group.multi ? (first.trek_title ?? "Trek") : hikeTitle(first.activity_name),
      notes: group.multi ? first.trek_notes : null,
      firstDay: days[0]!.date,
      lastDay: days.at(-1)!.date,
      days,
      nights: group.multi ? nightsBetween(days.map((d) => d.date)) : 0,
      companions: companions.get(id) ?? [],
      distanceM: sum((d) => d.distanceM),
      elevationGainM: sum((d) => d.elevationGainM),
      kcal: sum((d) => d.kcal),
      durationSeconds: sum((d) => d.durationSeconds),
      maxEleM: highest(days.map((d) => d.maxEleM)),
    });
  }
  return entries.sort((a, b) => b.firstDay.localeCompare(a.firstDay));
}

/** Nuits d'un trek : une par soir entre le premier et le dernier jour (jours de repos compris). */
export function nightsBetween(dates: readonly string[]): number {
  if (dates.length < 2) return 0;
  const sorted = [...dates].sort();
  const ms = Date.parse(`${sorted.at(-1)}T12:00:00Z`) - Date.parse(`${sorted[0]}T12:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export type TrekTotals = {
  treks: number;
  days: number;
  nights: number;
  distanceM: number;
  elevationGainM: number;
  kcal: number;
  maxEleM: number | null;
};

export function trekTotals(entries: readonly TrekEntry[]): TrekTotals {
  return entries.reduce<TrekTotals>(
    (t, e) => ({
      treks: t.treks + 1,
      days: t.days + e.days.length,
      nights: t.nights + e.nights,
      distanceM: t.distanceM + e.distanceM,
      elevationGainM: t.elevationGainM + e.elevationGainM,
      kcal: t.kcal + e.kcal,
      maxEleM: highest([t.maxEleM, e.maxEleM]),
    }),
    { treks: 0, days: 0, nights: 0, distanceM: 0, elevationGainM: 0, kcal: 0, maxEleM: null },
  );
}

/** Les années où il y a eu un trek, la plus récente d'abord (filtre de la page Treks). */
export function trekYears(entries: readonly { firstDay: string }[]): string[] {
  return [...new Set(entries.map((e) => e.firstDay.slice(0, 4)))].sort().reverse();
}

/** Kilomètres par jour de marche, en moyenne ; null sans jour de marche. */
export function averageDayKm(totals: Pick<TrekTotals, "days" | "distanceM">): number | null {
  return totals.days > 0 ? Math.round(totals.distanceM / totals.days / 100) / 10 : null;
}

async function companionsOf(db: Queryable, ids: readonly string[]): Promise<Map<string, { id: string; name: string }[]>> {
  if (!ids.length) return new Map();
  const rows = (
    await db.query<{ owner: string; id: string; name: string }>(
      `SELECT l.from_item_id AS owner, p.id, p.title AS name
         FROM item_links l JOIN items p ON p.id = l.to_item_id
        WHERE l.relation = 'involves' AND l.from_item_id = ANY($1::uuid[]) AND p.kind = 'person' AND p.archived_at IS NULL
        ORDER BY p.title`,
      [[...ids]],
    )
  ).rows;
  const map = new Map<string, { id: string; name: string }[]>();
  for (const r of rows) map.set(r.owner, [...(map.get(r.owner) ?? []), { id: r.id, name: r.name }]);
  return map;
}

// ── Écriture : regrouper, séparer, compagnons ─────────────────────────────

export const trekGroupSchema = z.object({
  workoutIds: z.array(z.uuid()).min(2).max(120),
  title: z.string().trim().min(1).max(200).nullish(),
  notes: z.string().trim().max(4000).nullish(),
});

/**
 * Regroupe des jours de marche en un trek. Un jour déjà dans un trek y est
 * retiré (et un trek vidé à un seul jour disparaît) : le dernier geste gagne.
 */
export async function groupTrek(db: Queryable, input: z.input<typeof trekGroupSchema>, actor: Actor): Promise<{ id: string }> {
  const data = trekGroupSchema.parse(input);
  return withTransaction(db, async (client) => {
    const ids = [...new Set(data.workoutIds)];
    const days = (
      await client.query<{ item_id: string; started_at: Date; activity_name: string; trek_item_id: string | null }>(
        `SELECT w.item_id, w.started_at, w.activity_name, d.trek_item_id FROM workouts w JOIN items i ON i.id = w.item_id
           LEFT JOIN trek_days d ON d.workout_item_id = w.item_id
          WHERE w.item_id = ANY($1::uuid[]) AND i.archived_at IS NULL AND w.status = 'done' FOR UPDATE OF w`,
        [ids],
      )
    ).rows.sort((a, b) => a.started_at.getTime() - b.started_at.getTime());
    if (days.length !== ids.length) throw new AppError("INVALID_INPUT", "une séance choisie n'existe plus");
    const previous = [...new Set(days.map((d) => d.trek_item_id).filter((t): t is string => t !== null))];
    // Un seul trek d'origine : on l'agrandit plutôt que d'en créer un autre (il garde son nom et ses compagnons).
    let trekId: string;
    if (previous.length === 1) {
      trekId = previous[0]!;
      if (data.title || data.notes !== undefined) {
        await updateItem(
          client,
          trekId,
          { ...(data.title ? { title: data.title } : {}), ...(data.notes !== undefined ? { summary: data.notes ?? null } : {}) },
          actor,
        );
      }
    } else {
      const item = await createItem(
        client,
        {
          kind: "trek",
          title: data.title ?? defaultTrekTitle(days[0]!.started_at, days.at(-1)!.started_at),
          summary: data.notes ?? null,
          contextId: (await client.query<{ context_id: string | null }>(`SELECT context_id FROM items WHERE id = $1`, [days[0]!.item_id]))
            .rows[0]?.context_id,
          occurredAt: days[0]!.started_at,
        },
        actor,
      );
      trekId = item.id;
      await client.query(`INSERT INTO treks (item_id) VALUES ($1)`, [trekId]);
    }
    await client.query(`DELETE FROM trek_days WHERE workout_item_id = ANY($1::uuid[])`, [ids]);
    await client.query(`DELETE FROM trek_days WHERE trek_item_id = $1`, [trekId]);
    for (const [index, day] of days.entries()) {
      await client.query(`INSERT INTO trek_days (trek_item_id, workout_item_id, position) VALUES ($1, $2, $3)`, [
        trekId,
        day.item_id,
        index + 1,
      ]);
    }
    for (const old of previous) if (old !== trekId) await dissolveIfSmall(client, old, actor);
    await emitEvent(client, { type: "sport.trek_changed", actor, itemId: trekId, payload: { days: days.length } });
    return { id: trekId };
  });
}

const TITLE_PARTS = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Brussels" });

/** « Trek du 3 au 5 mai 2024 », « du 30 avril au 2 mai 2024 » : un nom lisible tant qu'Alex n'en a pas donné. */
export function defaultTrekTitle(first: Date, last: Date): string {
  const part = (d: Date) => Object.fromEntries(TITLE_PARTS.formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>;
  const a = part(first);
  const b = part(last);
  const start = a.year !== b.year ? `${a.day} ${a.month} ${a.year}` : a.month !== b.month ? `${a.day} ${a.month}` : a.day;
  return `Trek du ${start} au ${b.day} ${b.month} ${b.year}`;
}

/** Les noms génériques des montres (« Hiking », « Randonnée ») disent seulement le sport. */
export function hikeTitle(activityName: string): string {
  return /^(hiking|hike|outdoor hike|randonn[ée]e|walking|walk|outdoor walk|marche)$/i.test(activityName.trim())
    ? "Randonnée"
    : activityName;
}

/** Un trek qui n'a plus qu'un jour (ou aucun) n'en est plus un. */
async function dissolveIfSmall(client: Queryable, trekId: string, actor: Actor): Promise<void> {
  const left = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM trek_days WHERE trek_item_id = $1`, [trekId])).rows[0]!.n;
  if (left >= 2) return;
  await client.query(`DELETE FROM trek_days WHERE trek_item_id = $1`, [trekId]);
  await archiveItem(client, trekId, actor);
}

/** Sépare un trek en jours simples (les séances restent, l'élément « trek » est archivé). */
export async function splitTrek(db: Queryable, trekId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const known = (await client.query(`SELECT 1 FROM treks WHERE item_id = $1 FOR UPDATE`, [trekId])).rowCount;
    if (!known) throw new AppError("NOT_FOUND", "trek introuvable");
    await client.query(`DELETE FROM trek_days WHERE trek_item_id = $1`, [trekId]);
    await dissolveIfSmall(client, trekId, actor);
  });
}

export const companionsSchema = z.object({ people: z.array(z.uuid()).max(30) });

/**
 * Les compagnons d'un trek ou d'une randonnée d'un jour : liens « Concerne »
 * vers des fiches de Contacts, ajoutés ou retirés pour coller à la liste.
 */
export async function setCompanions(db: Queryable, itemId: string, people: readonly string[], actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const owner = (
      await client.query<{ kind: string }>(`SELECT kind FROM items WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [itemId])
    ).rows[0];
    if (!owner || (owner.kind !== "trek" && owner.kind !== "workout")) throw new AppError("NOT_FOUND", "randonnée introuvable");
    const wanted = new Set(people);
    const found = (
      await client.query<{ id: string }>(`SELECT id FROM items WHERE id = ANY($1::uuid[]) AND kind = 'person' AND archived_at IS NULL`, [
        [...wanted],
      ])
    ).rows.map((r) => r.id);
    if (found.length !== wanted.size) throw new AppError("INVALID_INPUT", "une personne choisie n'existe plus dans Contacts");
    const current = (await listLinks(client, itemId)).filter((l) => l.relation === "involves" && l.item.kind === "person" && l.outgoing);
    for (const link of current) if (!wanted.has(link.item.id)) await unlinkItems(client, link.linkId, actor);
    for (const id of wanted) await linkItems(client, { fromItemId: itemId, toItemId: id, relation: "involves" }, actor);
  });
}

/**
 * Pour chaque randonnée, la suivante si elle commence au plus deux jours
 * après la fin de celle-ci (un jour de repos entre deux étapes reste un
 * trek) : la page propose alors de les relier.
 */
export function nextLinkable(entries: readonly TrekEntry[]): Map<string, TrekEntry> {
  const sorted = [...entries].sort((a, b) => a.firstDay.localeCompare(b.firstDay));
  const map = new Map<string, TrekEntry>();
  for (let i = 0; i < sorted.length - 1; i++) {
    const current = sorted[i]!;
    const next = sorted[i + 1]!;
    if (nightsBetween([current.lastDay, next.firstDay]) <= 2 && next.firstDay >= current.lastDay) map.set(current.id, next);
  }
  return map;
}
