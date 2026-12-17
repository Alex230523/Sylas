import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";

/**
 * Trajets en train habituels (lot 20, paquet « Pratique ») : Alex les garde
 * ici, et SYLAS montre les prochains trains de chacun et les perturbations
 * qui en nomment les gares, lus chez iRail (src/connectors/irail.ts). Rien
 * des horaires n'est écrit en base : ils sont relus à la demande.
 *
 * Les gares sont choisies dans la liste d'iRail : on garde leur identifiant
 * (BE.NMBS.…) et leur nom pour l'affichage.
 */

export type Station = { id: string; name: string };

/** Un trajet proposé par iRail : départ, arrivée, retards (en minutes), voies, correspondances. */
export type TrainTrip = {
  departure: string;
  departureDelay: number;
  departurePlatform: string | null;
  arrival: string;
  arrivalDelay: number;
  durationMinutes: number;
  transfers: number;
  canceled: boolean;
  /** Train du départ (IC 1234), et sa direction. */
  train: string | null;
  direction: string | null;
};

export type Disturbance = { title: string; description: string; link: string | null; at: string };

/** Ce que SYLAS lit chez iRail (port du module ; l'adaptateur est src/connectors/irail.ts). */
export type TrainSource = {
  stations(): Promise<Station[]>;
  trips(fromId: string, toId: string, options?: { results?: number }): Promise<TrainTrip[]>;
  disturbances(): Promise<Disturbance[]>;
};

/** Nom sans accents ni casse ni ponctuation, pour comparer « Bruxelles-Central » et « bruxelles central ». */
export function normalizeStationName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Perturbations qui nomment l'une des deux gares d'un trajet. */
export function disturbancesFor(all: readonly Disturbance[], stationNames: readonly string[]): Disturbance[] {
  const names = stationNames.map(normalizeStationName).filter((n) => n.length >= 3);
  return all.filter((d) => {
    const haystack = ` ${normalizeStationName(`${d.title} ${d.description}`)} `;
    return names.some((n) => haystack.includes(` ${n} `));
  });
}

export const MAX_TRAIN_ROUTES = 6;

const stationId = z.string().regex(/^BE\.NMBS\.[0-9]{9}$/, "gare inconnue : choisis-la dans la liste");
const stationName = z.string().trim().min(1).max(100);

export const trainRouteInputSchema = z
  .object({
    label: z.string().trim().max(60).nullish(),
    fromStationId: stationId,
    fromName: stationName,
    toStationId: stationId,
    toName: stationName,
  })
  .refine((v) => v.fromStationId !== v.toStationId, { message: "le départ et l'arrivée sont la même gare", path: ["toStationId"] });

export type TrainRoute = {
  id: string;
  label: string | null;
  fromStationId: string;
  fromName: string;
  toStationId: string;
  toName: string;
};

export async function listTrainRoutes(db: Queryable): Promise<TrainRoute[]> {
  const { rows } = await db.query<TrainRoute>(
    `SELECT id, label, from_station_id AS "fromStationId", from_name AS "fromName", to_station_id AS "toStationId", to_name AS "toName"
       FROM train_routes ORDER BY position, created_at`,
  );
  return rows;
}

export async function addTrainRoute(db: Queryable, input: z.input<typeof trainRouteInputSchema>, actor: Actor): Promise<string> {
  const data = trainRouteInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const count = Number((await client.query<{ n: string }>(`SELECT count(*) AS n FROM train_routes`)).rows[0]!.n);
    if (count >= MAX_TRAIN_ROUTES) throw new AppError("CONFLICT", `${MAX_TRAIN_ROUTES} trajets au plus : retires-en un d'abord`);
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO train_routes (label, from_station_id, from_name, to_station_id, to_name, position)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (from_station_id, to_station_id) DO NOTHING RETURNING id`,
      [data.label || null, data.fromStationId, data.fromName, data.toStationId, data.toName, count],
    );
    const id = inserted.rows[0]?.id;
    if (!id) throw new AppError("CONFLICT", "ce trajet est déjà dans la liste");
    await emitEvent(client, { type: "travel.train_route_changed", actor, payload: { routeId: id, action: "added" } });
    return id;
  });
}

export async function removeTrainRoute(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM train_routes WHERE id = $1`, [id]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "trajet introuvable");
    await emitEvent(client, { type: "travel.train_route_changed", actor, payload: { routeId: id, action: "removed" } });
    await audit(client, { actor, action: "travel.train_route_removed", target: id });
  });
}

export type TrainBoard = {
  route: TrainRoute;
  trips: TrainTrip[];
  disturbances: Disturbance[];
  /** iRail n'a pas répondu pour ce trajet : l'écran le dit au lieu d'afficher « aucun train ». */
  unavailable: boolean;
};

/**
 * Prochains trains de chaque trajet habituel, et ses perturbations. Une panne
 * d'iRail ne casse pas l'écran qui l'appelle : chaque trajet dit seulement
 * qu'il n'a pas pu être lu.
 */
export async function trainBoards(
  db: Queryable,
  source: TrainSource,
  options: { results?: number; limit?: number } = {},
): Promise<TrainBoard[]> {
  const routes = (await listTrainRoutes(db)).slice(0, options.limit ?? MAX_TRAIN_ROUTES);
  if (!routes.length) return [];
  const all = await source.disturbances().catch(() => [] as Disturbance[]);
  const boards: TrainBoard[] = [];
  // L'un après l'autre : iRail demande 3 requêtes par seconde au plus.
  for (const route of routes) {
    try {
      boards.push({
        route,
        trips: await source.trips(route.fromStationId, route.toStationId, { results: options.results ?? 3 }),
        disturbances: disturbancesFor(all, [route.fromName, route.toName]).slice(0, 3),
        unavailable: false,
      });
    } catch {
      boards.push({ route, trips: [], disturbances: [], unavailable: true });
    }
  }
  return boards;
}
