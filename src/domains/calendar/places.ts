import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { patchOf } from "../../lib/patch";
import {
  COMMUTE_MODES,
  MAX_COMMUTE_SECONDS,
  MIN_COMMUTE_SECONDS,
  PLACE_KINDS,
  REPEAT_SECONDS,
  type CommuteMode,
  type MeasuredCommute,
  type PlaceKind,
} from "./commute-format";

/**
 * Trajets et lieux (ADR 0085) : les lieux fréquents d'Alex, les signaux « parti » et « arrivé » de son iPhone, et
 * les trajets qu'ils dessinent. Un départ d'un lieu suivi d'une arrivée dans un autre fait un trajet, avec sa durée.
 * Rien n'est lu en continu : SYLAS ne sait que ce que l'iPhone signale aux lieux qu'Alex a choisis.
 */
export const MAX_PLACES = 30;

const name = z.string().trim().min(1).max(60);

export const placeInputSchema = z.object({
  name,
  kind: z.enum(PLACE_KINDS).default("other"),
  address: z.string().trim().max(200).nullish(),
});
export const placePatchSchema = patchOf(placeInputSchema);

export type FrequentPlace = { id: string; name: string; kind: PlaceKind; address: string | null };

export async function listPlaces(db: Queryable): Promise<FrequentPlace[]> {
  const { rows } = await db.query<FrequentPlace>(
    `SELECT id, name, kind, address FROM frequent_places WHERE archived_at IS NULL ORDER BY position, created_at`,
  );
  return rows;
}

const duplicate = (error: { code?: string }) => {
  if (error.code === "23505") throw new AppError("CONFLICT", "un lieu porte déjà ce nom");
  throw error;
};

export async function createPlace(db: Queryable, input: z.input<typeof placeInputSchema>, actor: Actor): Promise<string> {
  const data = placeInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const count = Number(
      (await client.query<{ n: string }>(`SELECT count(*) AS n FROM frequent_places WHERE archived_at IS NULL`)).rows[0]!.n,
    );
    if (count >= MAX_PLACES) throw new AppError("CONFLICT", `${MAX_PLACES} lieux au plus : retires-en un d'abord`);
    const inserted = await client
      .query<{ id: string }>(`INSERT INTO frequent_places (name, kind, address, position) VALUES ($1, $2, $3, $4) RETURNING id`, [
        data.name,
        data.kind,
        data.address || null,
        count,
      ])
      .catch(duplicate);
    const id = inserted.rows[0]!.id;
    await emitEvent(client, { type: "calendar.place_changed", actor, payload: { placeId: id, action: "created" } });
    return id;
  });
}

export async function updatePlace(db: Queryable, id: string, input: z.input<typeof placePatchSchema>, actor: Actor): Promise<void> {
  const data = placePatchSchema.parse(input);
  await withTransaction(db, async (client) => {
    const updated = await client
      .query(
        `UPDATE frequent_places SET
           name = coalesce($2, name),
           kind = coalesce($3, kind),
           address = CASE WHEN $4 THEN $5 ELSE address END
         WHERE id = $1 AND archived_at IS NULL`,
        [id, data.name ?? null, data.kind ?? null, data.address !== undefined, data.address || null],
      )
      .catch(duplicate);
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "lieu introuvable");
    await emitEvent(client, { type: "calendar.place_changed", actor, payload: { placeId: id, action: "updated" } });
  });
}

/** Retirer un lieu : il quitte la liste et n'écoute plus l'iPhone ; ses trajets déjà mesurés restent. */
export async function archivePlace(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const archived = await client.query(`UPDATE frequent_places SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!archived.rowCount) throw new AppError("NOT_FOUND", "lieu introuvable");
    await emitEvent(client, { type: "calendar.place_changed", actor, payload: { placeId: id, action: "archived" } });
    await audit(client, { actor, action: "calendar.place_archived", target: id });
  });
}

export const placeSignalSchema = z.object({
  /** L'identifiant du lieu, ou son nom tel qu'il est écrit dans SYLAS (casse et accents ignorés). */
  lieu: z.string().trim().min(1).max(60),
  sens: z.enum(["arrivee", "depart"]),
});

export type SignalResult = {
  /** Le même signal venait d'être reçu : rien de nouveau. */
  repeated: boolean;
  /** Le trajet que cette arrivée termine, s'il y en a un. */
  commute: { id: string; seconds: number } | null;
};

/**
 * Un signal de l'iPhone. Une arrivée qui suit de près un départ d'un AUTRE lieu fait un trajet. Un départ sans
 * arrivée, une arrivée sans départ, un trajet de plus de quatre heures ou de moins d'une minute : aucun trajet.
 */
export async function recordPlaceSignal(
  db: Queryable,
  input: z.input<typeof placeSignalSchema>,
  actor: Actor,
  now: Date,
): Promise<SignalResult> {
  const data = placeSignalSchema.parse(input);
  const kind = data.sens === "arrivee" ? "arrive" : "leave";
  return withTransaction(db, async (client) => {
    const isId = z.uuid().safeParse(data.lieu).success;
    const place = (
      await client.query<{ id: string }>(
        `SELECT id FROM frequent_places WHERE archived_at IS NULL AND ${isId ? "id = $1::uuid" : "f_unaccent(lower(trim(name))) = f_unaccent(lower($1))"}
          FOR UPDATE`,
        [data.lieu],
      )
    ).rows[0];
    if (!place) throw new AppError("NOT_FOUND", "lieu inconnu : il doit exister dans Agenda › Trajets et lieux");
    // Le dernier signal reçu, tous lieux confondus : c'est lui qui dit d'où l'on vient.
    const previous = (
      await client.query<{ place_id: string; kind: "arrive" | "leave"; at: Date }>(
        `SELECT place_id, kind, at FROM place_signals WHERE at <= $1 ORDER BY at DESC, created_at DESC LIMIT 1`,
        [now],
      )
    ).rows[0];
    const sinceSeconds = previous ? (now.getTime() - previous.at.getTime()) / 1000 : Infinity;
    if (previous && previous.place_id === place.id && previous.kind === kind && sinceSeconds < REPEAT_SECONDS) {
      return { repeated: true, commute: null };
    }
    await client.query(`INSERT INTO place_signals (place_id, kind, at) VALUES ($1, $2, $3)`, [place.id, kind, now]);
    const isCommute =
      kind === "arrive" &&
      previous?.kind === "leave" &&
      previous.place_id !== place.id &&
      sinceSeconds >= MIN_COMMUTE_SECONDS &&
      sinceSeconds <= MAX_COMMUTE_SECONDS;
    if (!isCommute) return { repeated: false, commute: null };
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO commutes (from_place_id, to_place_id, left_at, arrived_at, source) VALUES ($1, $2, $3, $4, 'iphone')
       ON CONFLICT (from_place_id, left_at) DO NOTHING RETURNING id`,
      [previous.place_id, place.id, previous.at, now],
    );
    const id = inserted.rows[0]?.id;
    if (!id) return { repeated: false, commute: null };
    await emitEvent(client, { type: "calendar.commute_changed", actor, payload: { commuteId: id, action: "recorded" } });
    return { repeated: false, commute: { id, seconds: Math.round(sinceSeconds) } };
  });
}

export type Commute = MeasuredCommute & { id: string; arrivedAt: Date };

/** Les trajets mesurés entre des lieux encore dans la liste, les plus récents d'abord. */
export async function listCommutes(db: Queryable, options: { limit?: number } = {}): Promise<Commute[]> {
  const { rows } = await db.query<{
    id: string;
    from_place_id: string;
    to_place_id: string;
    left_at: Date;
    arrived_at: Date;
    mode: CommuteMode | null;
  }>(
    `SELECT c.id, c.from_place_id, c.to_place_id, c.left_at, c.arrived_at, c.mode
       FROM commutes c
       JOIN frequent_places f ON f.id = c.from_place_id AND f.archived_at IS NULL
       JOIN frequent_places t ON t.id = c.to_place_id AND t.archived_at IS NULL
      ORDER BY c.left_at DESC LIMIT $1`,
    [options.limit ?? 500],
  );
  return rows.map((r) => ({
    id: r.id,
    fromPlaceId: r.from_place_id,
    toPlaceId: r.to_place_id,
    leftAt: r.left_at,
    arrivedAt: r.arrived_at,
    seconds: Math.round((r.arrived_at.getTime() - r.left_at.getTime()) / 1000),
    mode: r.mode,
  }));
}

export const commuteModeSchema = z.object({ mode: z.enum(COMMUTE_MODES).nullable() });

/** Dire comment un trajet a été fait : les durées du vélo et du tram ne se mélangent pas. */
export async function setCommuteMode(db: Queryable, id: string, input: z.input<typeof commuteModeSchema>, actor: Actor): Promise<void> {
  const { mode } = commuteModeSchema.parse(input);
  await withTransaction(db, async (client) => {
    const updated = await client.query(`UPDATE commutes SET mode = $2 WHERE id = $1`, [id, mode]);
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "trajet introuvable");
    await emitEvent(client, { type: "calendar.commute_changed", actor, payload: { commuteId: id, action: "mode_set" } });
  });
}

/** Retirer un trajet mal mesuré (un détour, un arrêt en route) : il ne compte plus dans l'habitude. */
export async function removeCommute(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM commutes WHERE id = $1`, [id]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "trajet introuvable");
    await emitEvent(client, { type: "calendar.commute_changed", actor, payload: { commuteId: id, action: "removed" } });
    await audit(client, { actor, action: "calendar.commute_removed", target: id });
  });
}
