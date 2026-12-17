import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { listOccurrences } from "../calendar/events";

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
  /** `arriveBy` : les trains qui arrivent avant cette heure (vers un rendez-vous), plutôt que les prochains départs. */
  trips(fromId: string, toId: string, options?: { results?: number; arriveBy?: Date }): Promise<TrainTrip[]>;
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

// ── Trains vers un rendez-vous (lot 20) ────────────────────────────────────

export const homeStationSchema = z.object({ stationId, name: stationName });

export async function getHomeStation(db: Queryable): Promise<Station | null> {
  const row = (await db.query<{ id: string; name: string }>(`SELECT home_station_id AS id, home_station_name AS name FROM train_settings`))
    .rows[0];
  return row ?? null;
}

export async function setHomeStation(db: Queryable, input: z.input<typeof homeStationSchema>, actor: Actor): Promise<Station> {
  const data = homeStationSchema.parse(input);
  return withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO train_settings (id, home_station_id, home_station_name) VALUES (true, $1, $2)
       ON CONFLICT (id) DO UPDATE SET home_station_id = $1, home_station_name = $2, updated_at = now()`,
      [data.stationId, data.name],
    );
    await emitEvent(client, { type: "travel.home_station_changed", actor, payload: {} });
    return { id: data.stationId, name: data.name };
  });
}

/**
 * La gare d'un lieu de rendez-vous : « Gare de Namur », « Rue de Fer 1, 5000
 * Namur » ou « Bruxelles-Midi » donnent Namur et Bruxelles-Midi. On prend le
 * plus long nom de gare qui apparaît en mots entiers (Bruxelles-Midi plutôt
 * que Bruxelles), et rien en dessous de trois lettres. Pur, testé à part.
 */
export function stationForLocation(location: string, stations: readonly Station[]): Station | null {
  const text = ` ${normalizeStationName(location)} `;
  let best: { station: Station; length: number } | null = null;
  for (const station of stations) {
    const name = normalizeStationName(station.name);
    if (name.length < 3 || !text.includes(` ${name} `)) continue;
    if (!best || name.length > best.length) best = { station, length: name.length };
  }
  return best?.station ?? null;
}

export type AppointmentTrains = {
  eventId: string;
  title: string;
  start: Date;
  station: Station;
  /** Les trains qui arrivent à temps, le plus tardif en dernier ; vide si iRail n'a rien proposé. */
  trips: TrainTrip[];
  unavailable: boolean;
};

/** Marge entre l'arrivée du train et le début du rendez-vous. */
export const APPOINTMENT_MARGIN_MINUTES = 15;

/**
 * Les trains à prendre pour les prochains rendez-vous dont le lieu est une
 * autre gare que celle de départ d'Alex : au plus `limit` rendez-vous (iRail
 * demande la mesure), dans les `hours` heures, pas commencés dans les vingt
 * minutes. Les deux derniers trains qui arrivent à temps, marge comprise.
 */
export async function trainsToAppointments(
  db: Queryable,
  source: TrainSource,
  options: { now?: Date; hours?: number; limit?: number } = {},
): Promise<AppointmentTrains[]> {
  const home = await getHomeStation(db);
  if (!home) return [];
  const now = options.now ?? new Date();
  const occurrences = (
    await listOccurrences(db, new Date(now.getTime() + 20 * 60_000), new Date(now.getTime() + (options.hours ?? 36) * 3_600_000))
  )
    .filter((o) => !o.allDay && o.status !== "cancelled" && o.location && o.start.getTime() > now.getTime() + 20 * 60_000)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  if (!occurrences.length) return [];
  let stations: Station[];
  try {
    stations = await source.stations();
  } catch {
    return [];
  }
  const out: AppointmentTrains[] = [];
  for (const o of occurrences) {
    if (out.length >= (options.limit ?? 2)) break;
    const station = stationForLocation(o.location!, stations);
    if (!station || station.id === home.id) continue;
    const deadline = new Date(o.start.getTime() - APPOINTMENT_MARGIN_MINUTES * 60_000);
    try {
      const trips = (await source.trips(home.id, station.id, { arriveBy: deadline, results: 4 }))
        .filter((t) => !t.canceled && new Date(t.arrival).getTime() + t.arrivalDelay * 60_000 <= deadline.getTime())
        .sort((a, b) => a.arrival.localeCompare(b.arrival))
        .slice(-2);
      out.push({ eventId: o.eventId, title: o.title, start: o.start, station, trips, unavailable: false });
    } catch {
      out.push({ eventId: o.eventId, title: o.title, start: o.start, station, trips: [], unavailable: true });
    }
  }
  return out;
}
