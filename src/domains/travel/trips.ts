import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { isLocalDate, localDate } from "../../lib/time";
import { spendingBetween, transactionsByIds, type TransactionRow } from "../finances/overview";
import { createTaskLinkedTo, getTask, type Task } from "../tasks/tasks";
import { CHECKLIST_TEMPLATE, checklistDueOn, TREK_PACK_TEMPLATE, tripStatus, type TripStatus } from "./format";
import { createPlace, notePlaceVisit, personalContextId, placeInputSchema } from "./places";
import type { PlaceKind } from "./format";

/**
 * Voyages (élément `trip`, ADR 0030) : dates, budget, itinéraire, checklist.
 *
 * L'état (idée, à venir, en cours, passé) se CALCULE depuis les dates. Les
 * dépenses sont des transactions des Finances reliées au voyage (lien
 * « Fait partie de ») ; la checklist, des tâches reliées au voyage (lien
 * « Prépare ») : rien n'est recopié, chaque module garde ses données.
 */
export type Trip = {
  id: string;
  title: string;
  contextId: string | null;
  destination: string | null;
  startsOn: string | null;
  endsOn: string | null;
  status: TripStatus;
  budgetCents: number | null;
  /** Monnaie du BUDGET. Les dépenses reliées, elles, sont toujours en euros (celles du compte). */
  currency: string;
  /** Euros pour une unité de la monnaie du budget, noté par Alex, et le jour de ce taux (`money.ts`). */
  fxRate: number | null;
  fxOn: string | null;
  journalSource: "claude" | "alex" | null;
  journalAt: Date | null;
  coverAssetId: string | null;
  photosSyncedAt: Date | null;
  /** Photos de la veille et du lendemain prises dans une ville du voyage (dernière lecture d'Immich). */
  edgePhotos: { before: number; after: number };
  photos: number;
  stops: number;
  /** Pays des étapes et des photos (codes ISO), par ordre alphabétique. */
  countries: string[];
  createdAt: Date;
  /** Ce voyage est un trek : sa checklist reçoit une liste de sac, et Sport › Treks le montre (31/12/2026). */
  trek: boolean;
};

export type TripStop = {
  id: string;
  placeId: string;
  name: string;
  kind: PlaceKind;
  city: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  position: number;
  arriveOn: string | null;
  leaveOn: string | null;
  notes: string | null;
};

export type TripDetail = Trip & { journal: string | null; itinerary: TripStop[] };

type TripRow = {
  item_id: string;
  title: string;
  context_id: string | null;
  destination: string | null;
  starts_on: string | null;
  ends_on: string | null;
  budget_cents: string | null;
  currency: string;
  fx_rate: string | null;
  fx_on: string | null;
  journal_source: "claude" | "alex" | null;
  journal_at: Date | null;
  cover_asset_id: string | null;
  photos_synced_at: Date | null;
  edge_photos_before: number;
  edge_photos_after: number;
  photos: number;
  stops: number;
  countries: string[];
  created_at: Date;
  trek: boolean;
};

const selectTrip = (extra = "") => `
  SELECT ${extra} t.item_id, i.title, i.context_id, t.destination, t.starts_on::text, t.ends_on::text, t.budget_cents::text, t.currency, t.fx_rate::text, t.fx_on::text,
         t.journal_source, t.journal_at, t.cover_asset_id, t.photos_synced_at, t.edge_photos_before, t.edge_photos_after, i.created_at, t.trek,
         (SELECT count(*)::int FROM trip_photos ph WHERE ph.trip_id = t.item_id) AS photos,
         (SELECT count(*)::int FROM trip_stops s WHERE s.trip_id = t.item_id) AS stops,
         coalesce((SELECT array_agg(c ORDER BY c) FROM (
                     SELECT p.country_code AS c FROM trip_stops s JOIN places p ON p.item_id = s.place_id
                      WHERE s.trip_id = t.item_id AND p.country_code IS NOT NULL
                     UNION
                     SELECT ph.country_code FROM trip_photos ph WHERE ph.trip_id = t.item_id AND ph.country_code IS NOT NULL
                   ) AS cc), '{}') AS countries
    FROM trips t JOIN items i ON i.id = t.item_id`;

function toTrip(r: TripRow, today: string): Trip {
  return {
    id: r.item_id,
    title: r.title,
    contextId: r.context_id,
    destination: r.destination,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    status: tripStatus({ startsOn: r.starts_on, endsOn: r.ends_on }, today),
    budgetCents: r.budget_cents === null ? null : Number(r.budget_cents),
    currency: r.currency,
    fxRate: r.fx_rate === null ? null : Number(r.fx_rate),
    fxOn: r.fx_on,
    journalSource: r.journal_source,
    journalAt: r.journal_at,
    coverAssetId: r.cover_asset_id,
    photosSyncedAt: r.photos_synced_at,
    edgePhotos: { before: r.edge_photos_before, after: r.edge_photos_after },
    photos: r.photos,
    stops: r.stops,
    countries: r.countries,
    createdAt: r.created_at,
    trek: r.trek,
  };
}

const STATUS_ORDER: Record<TripStatus, number> = { ongoing: 0, upcoming: 1, idea: 2, past: 3 };

/** En cours, puis à venir (le plus proche d'abord), idées, puis passés (le plus récent d'abord). */
export function sortTrips(trips: Trip[]): Trip[] {
  return trips.sort((a, b) => {
    const order = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (order) return order;
    if (a.status === "past") return (b.startsOn ?? "").localeCompare(a.startsOn ?? "");
    if (a.status === "idea") return b.createdAt.getTime() - a.createdAt.getTime();
    return (a.startsOn ?? "").localeCompare(b.startsOn ?? "");
  });
}

export async function listTrips(
  db: Queryable,
  today = localDate(),
  filter: { status?: TripStatus; from?: string; to?: string } = {},
): Promise<Trip[]> {
  const where = ["i.archived_at IS NULL"];
  const params: unknown[] = [];
  // Voyages qui touchent la période (bornes comprises) : sert au récap de l'année.
  if (filter.from && filter.to) {
    params.push(filter.from, filter.to);
    where.push(`t.starts_on <= $${params.length}::date AND t.ends_on >= $${params.length - 1}::date`);
  }
  const rows = await db.query<TripRow>(`${selectTrip()} WHERE ${where.join(" AND ")}`, params);
  const trips = rows.rows.map((r) => toTrip(r, today));
  return sortTrips(filter.status ? trips.filter((t) => t.status === filter.status) : trips);
}

export async function getTrip(db: Queryable, id: string, today = localDate()): Promise<TripDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<TripRow & { journal: string | null }>(`${selectTrip("t.journal,")} WHERE t.item_id = $1 AND i.archived_at IS NULL`, [id])
  ).rows[0];
  if (!row) return null;
  return { ...toTrip(row, today), journal: row.journal, itinerary: await listStops(db, id) };
}

export async function listStops(db: Queryable, tripId: string): Promise<TripStop[]> {
  return (
    await db.query<{
      id: string;
      place_id: string;
      title: string;
      kind: PlaceKind;
      city: string | null;
      country_code: string | null;
      latitude: number | null;
      longitude: number | null;
      position: number;
      arrive_on: string | null;
      leave_on: string | null;
      notes: string | null;
    }>(
      `SELECT s.id, s.place_id, i.title, p.kind, p.city, p.country_code, p.latitude, p.longitude, s.position,
              s.arrive_on::text, s.leave_on::text, s.notes
         FROM trip_stops s JOIN places p ON p.item_id = s.place_id JOIN items i ON i.id = p.item_id
        WHERE s.trip_id = $1 AND i.archived_at IS NULL
        ORDER BY s.position, s.arrive_on NULLS LAST, s.id`,
      [tripId],
    )
  ).rows.map((r) => ({
    id: r.id,
    placeId: r.place_id,
    name: r.title,
    kind: r.kind,
    city: r.city,
    countryCode: r.country_code,
    latitude: r.latitude,
    longitude: r.longitude,
    position: r.position,
    arriveOn: r.arrive_on,
    leaveOn: r.leave_on,
    notes: r.notes,
  }));
}

/** Voyages en cours un jour donné (une réservation de ce jour-là s'y rattache). */
export async function tripsCovering(db: Queryable, from: string, to: string = from): Promise<{ id: string; title: string }[]> {
  return (
    await db.query<{ item_id: string; title: string }>(
      `SELECT t.item_id, i.title FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.starts_on <= $2::date AND t.ends_on >= $1::date
        ORDER BY t.starts_on, t.item_id`,
      [from, to],
    )
  ).rows.map((r) => ({ id: r.item_id, title: r.title }));
}

// ── Création et modification ───────────────────────────────────────────

const date = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
/** Budget saisi dans la monnaie du voyage (euros par défaut) ; gardé en centimes, comme les Finances. */
const budget = z.number().min(0).max(1_000_000).nullish();
const currency = z
  .string()
  .regex(/^[A-Z]{3}$/, "devise à trois lettres (EUR)")
  .default("EUR");

const datesTogether = (t: { startsOn?: string | null; endsOn?: string | null }) => !t.startsOn === !t.endsOn;
const datesInOrder = (t: { startsOn?: string | null; endsOn?: string | null }) => !t.startsOn || !t.endsOn || t.startsOn <= t.endsOn;

export const tripInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    destination: optionalText(200),
    startsOn: date.nullish(),
    endsOn: date.nullish(),
    budget,
    currency,
    /** Ajoute la checklist type (tâches reliées au voyage) à un voyage daté et à venir. */
    checklist: z.boolean().default(false),
    /** Ce voyage est un trek : la checklist type reçoit aussi la liste de sac. */
    trek: z.boolean().default(false),
  })
  .refine(datesTogether, { message: "un voyage daté a un premier et un dernier jour", path: ["endsOn"] })
  .refine(datesInOrder, { message: "le dernier jour suit le premier", path: ["endsOn"] });

export const tripPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    destination: optionalText(200).optional(),
    startsOn: date.nullable().optional(),
    endsOn: date.nullable().optional(),
    budget: budget.optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    /** Taux du budget : euros pour une unité de sa monnaie. `null` l'efface. Noté par Alex, jamais cherché ailleurs. */
    rate: z.number().positive().max(1_000_000).nullable().optional(),
    /** Jour du taux ; sans lui, le jour où le taux est noté. */
    rateOn: date.nullable().optional(),
    trek: z.boolean().optional(),
  })
  .refine((t) => (t.startsOn === undefined) === (t.endsOn === undefined), {
    message: "les deux jours se changent ensemble",
    path: ["endsOn"],
  })
  .refine(datesTogether, { message: "un voyage daté a un premier et un dernier jour", path: ["endsOn"] })
  .refine(datesInOrder, { message: "le dernier jour suit le premier", path: ["endsOn"] });

const noon = (day: string | null | undefined) => (day ? new Date(`${day}T12:00:00Z`) : null);
const cents = (amount: number | null | undefined) => (amount === null || amount === undefined ? null : Math.round(amount * 100));

export async function createTrip(
  db: Queryable,
  input: z.input<typeof tripInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = tripInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "trip",
        title: data.title,
        contextId: await personalContextId(client),
        metadata: { module: "voyages" },
        occurredAt: noon(data.startsOn),
      },
      actor,
    );
    await client.query(
      `INSERT INTO trips (item_id, destination, starts_on, ends_on, budget_cents, currency, trek) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [item.id, data.destination, data.startsOn ?? null, data.endsOn ?? null, cents(data.budget), data.currency, data.trek],
    );
    if (data.checklist && data.startsOn && data.startsOn >= today) await addChecklist(client, item.id, actor, today);
    return item.id;
  });
}

export async function updateTrip(
  db: Queryable,
  id: string,
  patch: z.input<typeof tripPatchSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string[]> {
  const data = tripPatchSchema.parse(patch);
  return withTransaction(db, async (client) => {
    const current = (
      await client.query<{
        destination: string | null;
        starts_on: string | null;
        ends_on: string | null;
        budget_cents: string | null;
        currency: string;
        fx_rate: string | null;
        fx_on: string | null;
        trek: boolean;
      }>(
        `SELECT t.destination, t.starts_on::text, t.ends_on::text, t.budget_cents::text, t.currency, t.fx_rate::text, t.fx_on::text, t.trek
           FROM trips t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF t`,
        [id],
      )
    ).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "voyage introuvable");
    const next = {
      destination: data.destination === undefined ? current.destination : data.destination,
      startsOn: data.startsOn === undefined ? current.starts_on : data.startsOn,
      endsOn: data.endsOn === undefined ? current.ends_on : data.endsOn,
      budgetCents: data.budget === undefined ? (current.budget_cents === null ? null : Number(current.budget_cents)) : cents(data.budget),
      currency: data.currency ?? current.currency,
      trek: data.trek ?? current.trek,
    };
    const currentRate = current.fx_rate === null ? null : Number(current.fx_rate);
    if (next.currency === "EUR" && data.rate) throw new AppError("INVALID_INPUT", "Un budget en euros n'a pas de taux de change.");
    // Un taux vaut pour une monnaie : changer la monnaie sans redonner de taux efface l'ancien.
    const rate =
      next.currency === "EUR" ? null : data.rate !== undefined ? data.rate : next.currency !== current.currency ? null : currentRate;
    const rateOn = rate === null ? null : (data.rateOn ?? (rate !== currentRate ? today : (current.fx_on ?? today)));
    if (rateOn !== null && rateOn > today) throw new AppError("INVALID_INPUT", "Le jour du taux ne peut pas être à venir.");
    const datesChanged = next.startsOn !== current.starts_on || next.endsOn !== current.ends_on;
    const fields = await updateItem(
      client,
      id,
      { title: data.title, ...(datesChanged ? { occurredAt: noon(next.startsOn) } : {}) },
      actor,
      { emit: false },
    );
    const changed = fields.filter((f) => f !== "occurredAt");
    if (next.destination !== current.destination) changed.push("destination");
    if (datesChanged) changed.push("dates");
    if (next.budgetCents !== (current.budget_cents === null ? null : Number(current.budget_cents))) changed.push("budget");
    if (next.currency !== current.currency) changed.push("currency");
    if (rate !== currentRate || rateOn !== current.fx_on) changed.push("rate");
    if (next.trek !== current.trek) changed.push("trek");
    if (!changed.length) return changed;
    await client.query(
      `UPDATE trips SET destination = $2, starts_on = $3, ends_on = $4, budget_cents = $5, currency = $6, fx_rate = $8, fx_on = $9::date, trek = $10,
              photos_synced_at = CASE WHEN $7 THEN NULL ELSE photos_synced_at END,
              edge_photos_before = CASE WHEN $7 THEN 0 ELSE edge_photos_before END,
              edge_photos_after = CASE WHEN $7 THEN 0 ELSE edge_photos_after END
        WHERE item_id = $1`,
      [id, next.destination, next.startsOn, next.endsOn, next.budgetCents, next.currency, datesChanged, rate, rateOn, next.trek],
    );
    // D'autres jours : d'autres photos. Celles d'avant ne correspondent plus.
    if (datesChanged) await client.query(`DELETE FROM trip_photos WHERE trip_id = $1`, [id]);
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: changed } });
    return changed;
  });
}

/** Retire un voyage : il quitte les listes ; ses lieux, billets et dépenses restent. */
export async function removeTrip(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (
      !(await client.query(`SELECT 1 FROM trips t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL`, [id]))
        .rowCount
    ) {
      throw new AppError("NOT_FOUND", "voyage introuvable");
    }
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "travel.trip_removed", target: id });
  });
}

// ── Itinéraire ─────────────────────────────────────────────────────────

export const stopInputSchema = z
  .object({
    placeId: z.uuid().nullish(),
    place: placeInputSchema.nullish(),
    arriveOn: date.nullish(),
    leaveOn: date.nullish(),
    notes: optionalText(2000),
  })
  .refine((s) => Boolean(s.placeId) !== Boolean(s.place), { message: "un lieu connu ou un nouveau lieu", path: ["placeId"] })
  .refine((s) => !s.arriveOn || !s.leaveOn || s.arriveOn <= s.leaveOn, { message: "le départ suit l'arrivée", path: ["leaveOn"] });

export const stopPatchSchema = z
  .object({ arriveOn: date.nullable().optional(), leaveOn: date.nullable().optional(), notes: optionalText(2000).optional() })
  .refine((s) => Object.keys(s).length > 0, "rien à modifier");

async function lockTrip(db: Queryable, tripId: string): Promise<{ starts_on: string | null; ends_on: string | null; trek: boolean }> {
  const trip = (
    await db.query<{ starts_on: string | null; ends_on: string | null; trek: boolean }>(
      `SELECT t.starts_on::text, t.ends_on::text, t.trek FROM trips t JOIN items i ON i.id = t.item_id
        WHERE t.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF t`,
      [tripId],
    )
  ).rows[0];
  if (!trip) throw new AppError("NOT_FOUND", "voyage introuvable");
  return trip;
}

const itineraryChanged = (db: Queryable, tripId: string, actor: Actor) =>
  emitEvent(db, { type: "item.updated", actor, itemId: tripId, payload: { fields: ["itinerary"] } });

export async function addStop(
  db: Queryable,
  tripId: string,
  input: z.input<typeof stopInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = stopInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    await lockTrip(client, tripId);
    let placeId = data.placeId ?? null;
    if (placeId) {
      const known = await client.query(
        `SELECT 1 FROM places p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL`,
        [placeId],
      );
      if (!known.rowCount) throw new AppError("NOT_FOUND", "lieu introuvable");
    } else {
      placeId = await createPlace(client, { ...data.place!, visitedOn: null }, actor);
    }
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO trip_stops (trip_id, place_id, position, arrive_on, leave_on, notes)
         VALUES ($1, $2, coalesce((SELECT max(position) + 1 FROM trip_stops WHERE trip_id = $1), 0), $3, $4, $5)
         RETURNING id`,
        [tripId, placeId, data.arriveOn ?? null, data.leaveOn ?? null, data.notes],
      )
    ).rows[0]!.id;
    await itineraryChanged(client, tripId, actor);
    // Une étape d'un voyage déjà vécu est une visite.
    await recordTripVisits(client, tripId, actor, today);
    return id;
  });
}

export async function updateStop(
  db: Queryable,
  tripId: string,
  stopId: string,
  patch: z.input<typeof stopPatchSchema>,
  actor: Actor,
): Promise<void> {
  const data = stopPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    await lockTrip(client, tripId);
    const current = (
      await client.query<{ arrive_on: string | null; leave_on: string | null; notes: string | null }>(
        `SELECT arrive_on::text, leave_on::text, notes FROM trip_stops WHERE id = $1 AND trip_id = $2`,
        [stopId, tripId],
      )
    ).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "étape introuvable");
    const next = {
      arriveOn: data.arriveOn === undefined ? current.arrive_on : data.arriveOn,
      leaveOn: data.leaveOn === undefined ? current.leave_on : data.leaveOn,
      notes: data.notes === undefined ? current.notes : data.notes,
    };
    if (next.arriveOn && next.leaveOn && next.arriveOn > next.leaveOn) throw new AppError("INVALID_INPUT", "le départ suit l'arrivée");
    await client.query(`UPDATE trip_stops SET arrive_on = $2, leave_on = $3, notes = $4 WHERE id = $1`, [
      stopId,
      next.arriveOn,
      next.leaveOn,
      next.notes,
    ]);
    await itineraryChanged(client, tripId, actor);
  });
}

/** Monte ou descend une étape d'un cran (échange avec sa voisine). */
export async function moveStop(db: Queryable, tripId: string, stopId: string, direction: "up" | "down", actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockTrip(client, tripId);
    const stops = (
      await client.query<{ id: string }>(`SELECT id FROM trip_stops WHERE trip_id = $1 ORDER BY position, arrive_on NULLS LAST, id`, [
        tripId,
      ])
    ).rows;
    const index = stops.findIndex((s) => s.id === stopId);
    if (index < 0) throw new AppError("NOT_FOUND", "étape introuvable");
    const other = direction === "up" ? index - 1 : index + 1;
    if (other < 0 || other >= stops.length) return;
    [stops[index], stops[other]] = [stops[other]!, stops[index]!];
    // Positions renumérotées de 0 à n : l'ordre affiché est toujours celui-ci.
    for (const [position, stop] of stops.entries()) {
      await client.query(`UPDATE trip_stops SET position = $2 WHERE id = $1`, [stop.id, position]);
    }
    await itineraryChanged(client, tripId, actor);
  });
}

export async function removeStop(db: Queryable, tripId: string, stopId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockTrip(client, tripId);
    const removed = await client.query(`DELETE FROM trip_stops WHERE id = $1 AND trip_id = $2`, [stopId, tripId]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "étape introuvable");
    await itineraryChanged(client, tripId, actor);
  });
}

/**
 * Note les visites des étapes d'un voyage commencé (jusqu'à aujourd'hui) :
 * les lieux deviennent des pins de la carte, un pays nouveau est « découvert ».
 */
export async function recordTripVisits(db: Queryable, tripId: string, actor: Actor, today = localDate()): Promise<{ discovered: number }> {
  return withTransaction(db, async (client) => {
    const stops = (
      await client.query<{ place_id: string; from: string | null; to: string | null }>(
        `SELECT s.place_id, coalesce(s.arrive_on, t.starts_on)::text AS from, coalesce(s.leave_on, t.ends_on)::text AS to
           FROM trip_stops s JOIN trips t ON t.item_id = s.trip_id JOIN items i ON i.id = s.place_id
          WHERE s.trip_id = $1 AND i.archived_at IS NULL
          ORDER BY s.position, s.id`,
        [tripId],
      )
    ).rows;
    let discovered = 0;
    for (const stop of stops) {
      if (!stop.from || stop.from > today) continue;
      const to = !stop.to || stop.to > today ? today : stop.to;
      if ((await notePlaceVisit(client, stop.place_id, stop.from, to < stop.from ? stop.from : to, actor)).discovered) discovered++;
    }
    return { discovered };
  });
}

/** Voyages commencés dont les étapes n'ont pas toutes leur visite notée (rattrapage quotidien). */
export async function tripsWithUnrecordedVisits(db: Queryable, today = localDate()): Promise<string[]> {
  return (
    await db.query<{ trip_id: string }>(
      `SELECT DISTINCT s.trip_id FROM trip_stops s
         JOIN trips t ON t.item_id = s.trip_id JOIN items ti ON ti.id = t.item_id
         JOIN places p ON p.item_id = s.place_id JOIN items pi ON pi.id = p.item_id
        WHERE ti.archived_at IS NULL AND pi.archived_at IS NULL
          AND coalesce(s.arrive_on, t.starts_on) <= $1::date
          AND (p.first_visited_on IS NULL OR p.first_visited_on > coalesce(s.arrive_on, t.starts_on)
               OR p.last_visited_on < LEAST(coalesce(s.leave_on, t.ends_on), $1::date))`,
      [today],
    )
  ).rows.map((r) => r.trip_id);
}

/**
 * Lieux que le voyage « mentionne » (atlas) : nommés dans la note d'une étape et confirmés par Alex.
 * Ce ne sont ni des étapes ni des visites : seulement un lien.
 */
export async function tripMentions(db: Queryable, tripId: string): Promise<{ id: string; name: string }[]> {
  if (!z.uuid().safeParse(tripId).success) return [];
  return (
    await db.query<{ id: string; name: string }>(
      `SELECT i.id::text AS id, i.title AS name FROM item_links l JOIN items i ON i.id = l.to_item_id JOIN places p ON p.item_id = i.id
        WHERE l.from_item_id = $1 AND l.relation = 'mentions' AND i.archived_at IS NULL ORDER BY i.title, i.id`,
      [tripId],
    )
  ).rows;
}

// ── Checklist ─────────────────────────────────────────────────────────

/** Tâches reliées au voyage par « Prépare » (lues par le module Tâches). */
export async function tripChecklist(db: Queryable, tripId: string): Promise<Task[]> {
  const ids = (
    await db.query<{ id: string }>(
      `SELECT l.from_item_id AS id FROM item_links l JOIN items i ON i.id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'prepares' AND i.kind = 'task' AND i.archived_at IS NULL
        ORDER BY i.created_at, i.id`,
      [tripId],
    )
  ).rows;
  const tasks: Task[] = [];
  for (const { id } of ids) {
    const task = await getTask(db, id);
    if (task) tasks.push(task);
  }
  return tasks.sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || a.title.localeCompare(b.title, "fr"));
}

export type TripPreparation = {
  done: number;
  total: number;
  /** Ce qui reste à faire, la plus proche échéance d'abord. */
  open: { id: string; title: string; dueOn: string | null }[];
};

/**
 * Où en est la préparation de plusieurs voyages (31/12/2026, maquette Voyages validée) : pour chacun, les
 * lignes de sa checklist faites sur le total, et ce qui reste. Une ligne annulée ne compte ni d'un côté ni de
 * l'autre. Un voyage sans checklist n'apparaît pas.
 */
export async function tripsPreparation(db: Queryable, tripIds: readonly string[]): Promise<Map<string, TripPreparation>> {
  const out = new Map<string, TripPreparation>();
  if (tripIds.length === 0) return out;
  const rows = await db.query<{ trip_id: string; id: string; title: string; status: string; due_on: string | null }>(
    `SELECT l.to_item_id AS trip_id, i.id, i.title, t.status, t.due_on::text AS due_on
       FROM item_links l
       JOIN items i ON i.id = l.from_item_id AND i.kind = 'task' AND i.archived_at IS NULL
       JOIN tasks t ON t.item_id = i.id
      WHERE l.to_item_id = ANY($1) AND l.relation = 'prepares' AND t.status <> 'cancelled'
      ORDER BY t.due_on NULLS LAST, i.title, i.id`,
    [tripIds],
  );
  for (const r of rows.rows) {
    const entry = out.get(r.trip_id) ?? { done: 0, total: 0, open: [] };
    entry.total++;
    if (r.status === "done") entry.done++;
    else entry.open.push({ id: r.id, title: r.title, dueOn: r.due_on });
    out.set(r.trip_id, entry);
  }
  return out;
}

/**
 * Ajoute la checklist type à un voyage daté : une tâche par ligne, échéance
 * quelques jours avant le départ (jamais dans le passé). Une ligne déjà
 * présente (même titre) n'est pas recréée.
 */
export async function addChecklist(db: Queryable, tripId: string, actor: Actor, today = localDate()): Promise<number> {
  return withTransaction(db, async (client) => {
    const trip = await lockTrip(client, tripId);
    if (!trip.starts_on) throw new AppError("INVALID_INPUT", "la checklist demande des dates");
    const title = (await getItem(client, tripId))!.title;
    const existing = new Set((await tripChecklist(client, tripId)).map((t) => t.title));
    const contextId = await personalContextId(client);
    let created = 0;
    // Un trek : la checklist type, puis sa liste de sac.
    for (const line of trip.trek ? [...CHECKLIST_TEMPLATE, ...TREK_PACK_TEMPLATE] : CHECKLIST_TEMPLATE) {
      const taskTitle = `${line.title} — ${title}`.slice(0, 500);
      if (existing.has(taskTitle)) continue;
      await createTaskLinkedTo(
        client,
        { title: taskTitle, contextId, dueOn: checklistDueOn(trip.starts_on, line.daysBefore, today), importance: 2 },
        { itemId: tripId, relation: "prepares" },
        actor,
      );
      created++;
    }
    return created;
  });
}

// ── Budget et dépenses ─────────────────────────────────────────────────

export type TripSpending = {
  linked: TransactionRow[];
  /** Dépensé : sorties moins remboursements des transactions reliées (centimes, positif). */
  spentCents: number;
  /** Dépenses faites pendant le voyage, pas encore reliées : à relier d'un clic. */
  suggestions: TransactionRow[];
  /** Dépenses reliées aussi à un autre voyage : comptées ici, mais une seule fois dans un total de plusieurs voyages. */
  shared: Record<string, { id: string; title: string }[]>;
};

async function linkedTransactionIds(db: Queryable, tripId: string): Promise<string[]> {
  return (
    await db.query<{ id: string }>(
      `SELECT l.from_item_id AS id FROM item_links l JOIN items i ON i.id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'part_of' AND i.kind = 'transaction'`,
      [tripId],
    )
  ).rows.map((r) => r.id);
}

export async function tripSpending(db: Queryable, tripId: string, today = localDate()): Promise<TripSpending> {
  const trip = (
    await db.query<{ starts_on: string | null; ends_on: string | null }>(
      `SELECT starts_on::text, ends_on::text FROM trips WHERE item_id = $1`,
      [tripId],
    )
  ).rows[0];
  if (!trip) throw new AppError("NOT_FOUND", "voyage introuvable");
  const ids = await linkedTransactionIds(db, tripId);
  const linked = await transactionsByIds(db, ids);
  const known = new Set(ids);
  let suggestions: TransactionRow[] = [];
  if (trip.starts_on && trip.ends_on && trip.starts_on <= today) {
    const end = trip.ends_on < today ? trip.ends_on : today;
    suggestions = (await spendingBetween(db, trip.starts_on, end, 60)).filter((t) => !known.has(t.itemId)).slice(0, 30);
  }
  const others = ids.length
    ? (
        await db.query<{ transaction_id: string; id: string; title: string }>(
          `SELECT l.from_item_id::text AS transaction_id, ti.id::text AS id, ti.title
             FROM item_links l JOIN trips t ON t.item_id = l.to_item_id JOIN items ti ON ti.id = t.item_id
            WHERE l.from_item_id = ANY($1::uuid[]) AND l.relation = 'part_of' AND l.to_item_id <> $2 AND ti.archived_at IS NULL
            ORDER BY ti.title, ti.id`,
          [ids, tripId],
        )
      ).rows
    : [];
  const shared: TripSpending["shared"] = {};
  for (const o of others) (shared[o.transaction_id] ??= []).push({ id: o.id, title: o.title });
  return { linked, spentCents: linked.reduce((sum, t) => sum - t.amountCents, 0), suggestions, shared };
}

async function assertTransaction(db: Queryable, transactionId: string): Promise<void> {
  if (!z.uuid().safeParse(transactionId).success) throw new AppError("NOT_FOUND", "transaction introuvable");
  const item = await getItem(db, transactionId);
  if (!item || item.kind !== "transaction") throw new AppError("NOT_FOUND", "transaction introuvable");
}

export async function linkTripTransaction(db: Queryable, tripId: string, transactionId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockTrip(client, tripId);
    await assertTransaction(client, transactionId);
    await linkItems(client, { fromItemId: transactionId, toItemId: tripId, relation: "part_of" }, actor);
  });
}

export async function unlinkTripTransaction(db: Queryable, tripId: string, transactionId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockTrip(client, tripId);
    const link = (
      await client.query<{ id: string }>(`SELECT id FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = 'part_of'`, [
        transactionId,
        tripId,
      ])
    ).rows[0];
    if (!link) throw new AppError("NOT_FOUND", "cette dépense n'est pas reliée au voyage");
    await unlinkItems(client, link.id, actor);
  });
}
