import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import {
  domainOf,
  entityName,
  isEntityId,
  keepEntity,
  MAX_ENTITIES,
  pickAttributes,
  type EntityAttributes,
  type HomeEntity,
  type RawState,
} from "./format";
import { recordReadings } from "./sensor-history";

/**
 * La copie de l'état de la maison (lot 9, ADR 0035) : Home Assistant reste la
 * source ; SYLAS en garde une copie pour afficher la page Maison sans
 * l'attendre, et pour que les règles sachent quelles scènes existent.
 *
 * - `replaceSnapshot` (connecteur, toutes les 5 minutes) remplace la copie ;
 *   un appareil disparu de Home Assistant disparaît ici (l'épingle d'Alex
 *   reste tant qu'il existe) ;
 * - `applyStates` met à jour ce qu'une action vient de changer ;
 * - aucun nom d'appareil ni état dans les événements : seulement des nombres.
 */
type Row = {
  entity_id: string;
  domain: string;
  name: string;
  area: string | null;
  state: string;
  attributes: EntityAttributes;
  last_changed: Date | null;
  favorite: boolean;
};

const COLUMNS = `entity_id, domain, name, area, state, attributes, last_changed, favorite`;

function toEntity(row: Row): HomeEntity {
  return {
    entityId: row.entity_id,
    domain: row.domain,
    name: row.name,
    area: row.area,
    state: row.state,
    attributes: row.attributes ?? {},
    lastChanged: row.last_changed,
    favorite: row.favorite,
  };
}

function changedAt(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Remplace la copie par les états lus (seuls les appareils gardés, 2 000 au plus). */
export async function replaceSnapshot(
  db: Queryable,
  states: RawState[],
  areas: Map<string, string>,
  actor: Actor,
): Promise<{ entities: number; removed: number }> {
  const kept = states.filter(keepEntity).slice(0, MAX_ENTITIES);
  return withTransaction(db, async (client) => {
    for (const s of kept) {
      await client.query(
        `INSERT INTO home_entities (entity_id, domain, name, area, state, attributes, last_changed, seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (entity_id) DO UPDATE SET domain = EXCLUDED.domain, name = EXCLUDED.name, area = EXCLUDED.area,
           state = EXCLUDED.state, attributes = EXCLUDED.attributes, last_changed = EXCLUDED.last_changed, seen_at = now()`,
        [
          s.entity_id,
          domainOf(s.entity_id),
          entityName(s),
          areas.get(s.entity_id) ?? null,
          s.state.slice(0, 255),
          JSON.stringify(pickAttributes(s.attributes)),
          changedAt(s.last_changed),
        ],
      );
    }
    const removed = await client.query(`DELETE FROM home_entities WHERE NOT (entity_id = ANY($1::text[]))`, [kept.map((s) => s.entity_id)]);
    // ADR 0059 : un relevé des capteurs qu'Alex a choisi d'historiser, et l'effacement de ce qui est trop vieux.
    await recordReadings(client, kept);
    await emitEvent(client, {
      type: "home.synced",
      actor,
      payload: { entities: kept.length, removed: removed.rowCount ?? 0 },
    });
    return { entities: kept.length, removed: removed.rowCount ?? 0 };
  });
}

/** Met à jour les appareils déjà connus que Home Assistant dit avoir changés (après une action). */
export async function applyStates(db: Queryable, states: RawState[]): Promise<number> {
  let updated = 0;
  for (const s of states) {
    if (!isEntityId(s.entity_id) || typeof s.state !== "string") continue;
    const result = await db.query(
      `UPDATE home_entities SET state = $2, attributes = $3, last_changed = coalesce($4, last_changed), seen_at = now() WHERE entity_id = $1`,
      [s.entity_id, s.state.slice(0, 255), JSON.stringify(pickAttributes(s.attributes)), changedAt(s.last_changed)],
    );
    updated += result.rowCount ?? 0;
  }
  return updated;
}

export async function listEntities(db: Queryable, filter: { domain?: string; area?: string } = {}): Promise<HomeEntity[]> {
  const rows = await db.query<Row>(
    `SELECT ${COLUMNS} FROM home_entities
      WHERE ($1::text IS NULL OR domain = $1) AND ($2::text IS NULL OR area = $2)
      ORDER BY favorite DESC, area NULLS LAST, name`,
    [filter.domain ?? null, filter.area ?? null],
  );
  return rows.rows.map(toEntity);
}

export async function getEntity(db: Queryable, entityId: string): Promise<HomeEntity | null> {
  if (!isEntityId(entityId)) return null;
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM home_entities WHERE entity_id = $1`, [entityId])).rows[0];
  return row ? toEntity(row) : null;
}

export async function setFavorite(db: Queryable, entityId: string, favorite: boolean, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE home_entities SET favorite = $2 WHERE entity_id = $1`, [entityId, favorite]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "appareil inconnu : relis la maison");
    await emitEvent(client, { type: "home.favorite_changed", actor, payload: { favorite } });
  });
}

/** Ce que le cockpit et la page Maison résument : lumières allumées, ouvertures, températures. */
export type HomeSummary = {
  entities: number;
  lightsOn: number;
  openings: number;
  temperatures: { name: string; value: number }[];
  lastSeenAt: Date | null;
};

export async function homeSummary(db: Queryable): Promise<HomeSummary> {
  const row = (
    await db.query<{ entities: number; lights_on: number; openings: number; last_seen: Date | null }>(
      `SELECT count(*)::int AS entities,
              count(*) FILTER (WHERE domain = 'light' AND state = 'on')::int AS lights_on,
              count(*) FILTER (WHERE (domain = 'binary_sensor' AND attributes->>'deviceClass' IN ('door', 'window', 'opening', 'garage_door') AND state = 'on')
                                  OR (domain = 'cover' AND state IN ('open', 'opening')))::int AS openings,
              max(seen_at) AS last_seen
         FROM home_entities`,
    )
  ).rows[0]!;
  const temps = await db.query<{ name: string; value: number }>(
    `SELECT name, (attributes->>'currentTemperature')::float AS value FROM home_entities
      WHERE domain = 'climate' AND attributes ? 'currentTemperature' ORDER BY favorite DESC, name LIMIT 4`,
  );
  return {
    entities: row.entities,
    lightsOn: row.lights_on,
    openings: row.openings,
    temperatures: temps.rows,
    lastSeenAt: row.last_seen,
  };
}

// ── Réglages des règles ──────────────────────────────────────────────────

export type HomeSettings = {
  movieScene: string | null;
  movieEndScene: string | null;
  awayScene: string | null;
  backScene: string | null;
  awayMailboxes: string[];
  awayMessage: string | null;
  movieSceneAt: Date | null;
};

const sceneId = z
  .string()
  .regex(/^scene\.[a-z0-9_]+$/, "scène attendue")
  .max(255)
  .nullable();

export const homeSettingsSchema = z
  .object({
    movieScene: sceneId,
    movieEndScene: sceneId,
    awayScene: sceneId,
    backScene: sceneId,
    awayMailboxes: z
      .array(
        z
          .string()
          .regex(/^[a-z0-9-]+$/)
          .max(60),
      )
      .max(10),
    awayMessage: z
      .string()
      .trim()
      .max(2000)
      .nullable()
      .transform((v) => v || null),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

export async function getHomeSettings(db: Queryable): Promise<HomeSettings> {
  const row = (
    await db.query<{
      movie_scene: string | null;
      movie_end_scene: string | null;
      away_scene: string | null;
      back_scene: string | null;
      away_mailboxes: string[];
      away_message: string | null;
      movie_scene_at: Date | null;
    }>(`SELECT movie_scene, movie_end_scene, away_scene, back_scene, away_mailboxes, away_message, movie_scene_at FROM home_settings`)
  ).rows[0];
  return {
    movieScene: row?.movie_scene ?? null,
    movieEndScene: row?.movie_end_scene ?? null,
    awayScene: row?.away_scene ?? null,
    backScene: row?.back_scene ?? null,
    awayMailboxes: row?.away_mailboxes ?? [],
    awayMessage: row?.away_message ?? null,
    movieSceneAt: row?.movie_scene_at ?? null,
  };
}

/**
 * Enregistre les réglages : une scène doit exister dans la copie de la maison,
 * une boîte doit être une boîte mail branchée.
 */
export async function updateHomeSettings(db: Queryable, input: z.input<typeof homeSettingsSchema>, actor: Actor): Promise<HomeSettings> {
  const data = homeSettingsSchema.parse(input);
  return withTransaction(db, async (client) => {
    for (const scene of [data.movieScene, data.movieEndScene, data.awayScene, data.backScene]) {
      if (!scene) continue;
      const found = await client.query(`SELECT 1 FROM home_entities WHERE entity_id = $1 AND domain = 'scene'`, [scene]);
      if (!found.rowCount) throw new AppError("INVALID_INPUT", "scène inconnue de Home Assistant : relis la maison");
    }
    for (const mailbox of data.awayMailboxes ?? []) {
      const found = await client.query(`SELECT 1 FROM connectors WHERE id = $1 AND kind IN ('gmail', 'outlook-graph')`, [mailbox]);
      if (!found.rowCount) throw new AppError("INVALID_INPUT", "boîte mail inconnue");
    }
    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (data.movieScene !== undefined) set("movie_scene", data.movieScene);
    if (data.movieEndScene !== undefined) set("movie_end_scene", data.movieEndScene);
    if (data.awayScene !== undefined) set("away_scene", data.awayScene);
    if (data.backScene !== undefined) set("back_scene", data.backScene);
    if (data.awayMailboxes !== undefined) set("away_mailboxes", data.awayMailboxes);
    if (data.awayMessage !== undefined) set("away_message", data.awayMessage);
    await client.query(`UPDATE home_settings SET ${sets.join(", ")}, updated_at = now()`, params);
    await audit(client, { actor, action: "home.settings_saved", details: { fields: Object.keys(data).sort() } });
    return getHomeSettings(client);
  });
}

/** Note qu'une scène de la soirée vient d'être posée (la règle ne la repose pas pour le même film). */
export async function markMovieScene(db: Queryable, step: "start" | "end", at: Date): Promise<void> {
  await db.query(`UPDATE home_settings SET ${step === "start" ? "movie_scene_at" : "movie_end_scene_at"} = $1`, [at]);
}

/** Dernières scènes de la soirée posées par la règle. */
export async function movieSceneMarks(db: Queryable): Promise<{ start: Date | null; end: Date | null }> {
  const row = (
    await db.query<{ movie_scene_at: Date | null; movie_end_scene_at: Date | null }>(
      `SELECT movie_scene_at, movie_end_scene_at FROM home_settings`,
    )
  ).rows[0];
  return { start: row?.movie_scene_at ?? null, end: row?.movie_end_scene_at ?? null };
}
