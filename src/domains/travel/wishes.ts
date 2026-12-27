import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { isLocalDate, localDate, TIME_ZONE } from "../../lib/time";
import { countryName } from "./countries";
import { countryCodeSchema, createPlace } from "./places";
import { addStop, createTrip } from "./trips";
import { carryWishTasks } from "./wish-extras";
import { compareWithCalendar, wishWindow, type DayRange, type WishCalendar } from "./wish-calendar";
import { WISH_SEASONS, type WishPriority, type WishRow, type WishSeason, type WishStage } from "./wish-compare";

/**
 * Atlas, lot 14 : la liste de souhaits détaillée.
 *
 * Un souhait est un lieu (`places.presence = 'wishlist'`). Ce fichier garde ce
 * qu'Alex en dit (`travel_wishes`) et le fil « souhait → voyage prévu →
 * réalisé ». « Réalisé » ne s'écrit jamais : il se lit dans les jours de visite
 * du lieu, posés par le voyage une fois vécu.
 *
 * Les événements disent qu'un souhait a bougé, jamais le lieu, le budget ni
 * ce qu'Alex veut y faire.
 */
const euros = z.number().min(0).max(1_000_000).nullish();
const cents = (amount: number | null | undefined) => (amount === null || amount === undefined ? null : Math.round(amount * 100));
const day = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");

const details = {
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullish(),
  season: z.enum(WISH_SEASONS).nullish(),
  year: z.number().int().min(2000).max(2100).nullish(),
  days: z.number().int().min(1).max(365).nullish(),
  /** En euros, comme le budget d'un voyage. */
  budget: euros,
  saved: euros,
  activities: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
};

/** Le formulaire envoie toujours toutes les cases : une case vide efface la valeur. */
export const wishInputSchema = z.object(details);

export const wishCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  countryCode: countryCodeSchema.nullish(),
  ...details,
});

export const wishPlanSchema = z
  .object({ startsOn: day.nullish(), endsOn: day.nullish() })
  .refine((t) => !t.startsOn === !t.endsOn, { message: "un voyage daté a un premier et un dernier jour", path: ["endsOn"] })
  .refine((t) => !t.startsOn || !t.endsOn || t.startsOn <= t.endsOn, { message: "le dernier jour suit le premier", path: ["endsOn"] });

type Details = z.output<typeof wishInputSchema>;

async function lockPlace(db: Queryable, placeId: string) {
  const place = (
    await db.query<{
      title: string;
      country_code: string | null;
      presence: string | null;
      first_visited_on: string | null;
      source: string;
    }>(
      `SELECT i.title, p.country_code, p.presence, p.first_visited_on::text, p.source
         FROM places p JOIN items i ON i.id = p.item_id
        WHERE p.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF p`,
      [placeId],
    )
  ).rows[0];
  if (!place) throw new AppError("NOT_FOUND", "lieu introuvable");
  return place;
}

async function writeDetails(db: Queryable, placeId: string, data: Details, today: string): Promise<boolean> {
  const result = await db.query<{ created: boolean }>(
    `INSERT INTO travel_wishes (place_id, priority, season, target_year, days, budget_cents, saved_cents, activities, wished_on)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (place_id) DO UPDATE
       SET priority = $2, season = $3, target_year = $4, days = $5, budget_cents = $6, saved_cents = $7, activities = $8
     RETURNING (xmax = 0) AS created`,
    [
      placeId,
      data.priority ?? null,
      data.season ?? null,
      data.year ?? null,
      data.days ?? null,
      cents(data.budget),
      cents(data.saved),
      data.activities,
      today,
    ],
  );
  return result.rows[0]!.created;
}

/**
 * Enregistre le détail d'un souhait. Un lieu sans visite devient un souhait
 * s'il ne l'était pas ; un lieu déjà visité ne redevient pas un souhait
 * (on y retourne par un voyage, pas par une envie).
 */
export async function saveWish(
  db: Queryable,
  placeId: string,
  input: z.input<typeof wishInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = wishInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const place = await lockPlace(client, placeId);
    const known = await client.query(`SELECT 1 FROM travel_wishes WHERE place_id = $1`, [placeId]);
    if (!known.rowCount && (place.first_visited_on !== null || place.presence === "confirmed"))
      throw new AppError("INVALID_INPUT", "Tu es déjà allé dans ce lieu : ce n'est plus un souhait.");
    if (place.first_visited_on === null && place.presence !== "confirmed" && place.presence !== "wishlist")
      await client.query(`UPDATE places SET presence = 'wishlist' WHERE item_id = $1`, [placeId]);
    const created = await writeDetails(client, placeId, data, today);
    await emitEvent(client, { type: "travel.wish_saved", actor, itemId: placeId, payload: { created } });
  });
}

/** Un nouveau souhait : le lieu (sans visite) et son détail, d'un seul geste. */
export async function createWish(
  db: Queryable,
  input: z.input<typeof wishCreateSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const { name, countryCode, ...rest } = wishCreateSchema.parse(input);
  return withTransaction(db, async (client) => {
    const placeId = await createPlace(client, { name, countryCode: countryCode ?? null, kind: "city" }, actor);
    await client.query(`UPDATE places SET presence = 'wishlist' WHERE item_id = $1`, [placeId]);
    await writeDetails(client, placeId, rest, today);
    await emitEvent(client, { type: "travel.wish_saved", actor, itemId: placeId, payload: { created: true } });
    return placeId;
  });
}

/**
 * Retire un lieu des souhaits : son détail est effacé. Le lieu reste ; une
 * épingle importée redevient « à confirmer », un lieu saisi n'a plus de statut.
 * Le voyage déjà né du souhait n'est pas touché.
 */
export async function removeWish(db: Queryable, placeId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const place = await lockPlace(client, placeId);
    await client.query(`DELETE FROM travel_wishes WHERE place_id = $1`, [placeId]);
    if (place.presence === "wishlist")
      await client.query(`UPDATE places SET presence = $2 WHERE item_id = $1`, [
        placeId,
        place.source === "pin_traveler" ? "to_confirm" : null,
      ]);
    await emitEvent(client, { type: "travel.wish_removed", actor, itemId: placeId, payload: {} });
  });
}

/**
 * Fait d'un souhait un voyage : un voyage au nom du lieu, avec ce lieu pour
 * étape et le budget noté. Sans dates, c'est une idée de voyage. Un souhait ne
 * donne qu'un voyage à la fois : tant que le premier existe, on l'ouvre.
 */
export async function planWish(
  db: Queryable,
  placeId: string,
  input: z.input<typeof wishPlanSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = wishPlanSchema.parse(input);
  return withTransaction(db, async (client) => {
    const place = await lockPlace(client, placeId);
    const wish = (
      await client.query<{ budget_cents: string | null; trip_id: string | null }>(
        `SELECT w.budget_cents::text, CASE WHEN ti.archived_at IS NULL THEN w.trip_id::text END AS trip_id
           FROM travel_wishes w LEFT JOIN items ti ON ti.id = w.trip_id WHERE w.place_id = $1`,
        [placeId],
      )
    ).rows[0];
    if (!wish && place.presence !== "wishlist") throw new AppError("INVALID_INPUT", "Ce lieu n'est pas dans tes souhaits.");
    if (wish?.trip_id) throw new AppError("CONFLICT", "Ce souhait a déjà son voyage.");
    if (!wish) await writeDetails(client, placeId, wishInputSchema.parse({}), today);
    const tripId = await createTrip(
      client,
      {
        title: place.title,
        destination: place.country_code ? countryName(place.country_code) : null,
        startsOn: data.startsOn ?? null,
        endsOn: data.endsOn ?? null,
        budget: wish?.budget_cents ? Number(wish.budget_cents) / 100 : null,
      },
      actor,
      today,
    );
    await addStop(client, tripId, { placeId, arriveOn: data.startsOn ?? null, leaveOn: data.endsOn ?? null }, actor, today);
    // Les compagnons du souhait deviennent les accompagnants du voyage (pour tout le voyage, pas pour une étape).
    const companions = await client.query(
      `INSERT INTO trip_companions (trip_id, person_id)
       SELECT $2, c.person_id FROM travel_wish_companions c
         JOIN crm_people p ON p.item_id = c.person_id JOIN items i ON i.id = p.item_id
        WHERE c.place_id = $1 AND i.archived_at IS NULL AND p.merged_into IS NULL
       ON CONFLICT DO NOTHING`,
      [placeId, tripId],
    );
    if (companions.rowCount)
      await emitEvent(client, { type: "travel.companion_changed", actor, itemId: tripId, payload: { action: "added" } });
    // Les tâches encore ouvertes du souhait préparent aussi le voyage : elles arrivent dans sa checklist.
    await carryWishTasks(client, placeId, tripId, actor);
    await client.query(`UPDATE travel_wishes SET trip_id = $2, planned_on = $3 WHERE place_id = $1`, [placeId, tripId, today]);
    await emitEvent(client, { type: "travel.wish_planned", actor, itemId: placeId, payload: { dated: Boolean(data.startsOn) } });
    return tripId;
  });
}

type Row = {
  place_id: string;
  name: string;
  country_code: string | null;
  presence: string | null;
  first_visited_on: string | null;
  priority: number | null;
  season: string | null;
  target_year: number | null;
  days: number | null;
  budget_cents: string | null;
  saved_cents: string | null;
  activities: string | null;
  wished_on: string | null;
  planned_on: string | null;
  trip_id: string | null;
  trip_title: string | null;
  trip_starts_on: string | null;
  has_stop: boolean;
};

const QUERY = `
  SELECT p.item_id::text AS place_id, i.title AS name, p.country_code, p.presence, p.first_visited_on::text,
         w.priority, w.season, w.target_year, w.days, w.budget_cents::text, w.saved_cents::text, w.activities,
         w.wished_on::text, w.planned_on::text,
         t.item_id::text AS trip_id, ti.title AS trip_title, t.starts_on::text AS trip_starts_on,
         EXISTS (SELECT 1 FROM trip_stops s JOIN items si ON si.id = s.trip_id WHERE s.place_id = p.item_id AND si.archived_at IS NULL) AS has_stop
    FROM places p
    JOIN items i ON i.id = p.item_id
    LEFT JOIN travel_wishes w ON w.place_id = p.item_id
    LEFT JOIN items ti ON ti.id = w.trip_id AND ti.archived_at IS NULL
    LEFT JOIN trips t ON t.item_id = ti.id
   WHERE i.archived_at IS NULL`;

/** Un détail gardé sur un lieu remis « à confirmer » n'en fait pas un souhait : il faut l'être, ou l'avoir été jusqu'au voyage. */
const isWish = (r: Row, wish: WishRow) => wish.stage !== "wish" || r.presence === "wishlist";

function toWish(r: Row, today: string): WishRow {
  const visited = r.first_visited_on !== null && r.first_visited_on <= today;
  const stage: WishStage = visited || r.presence === "confirmed" ? "done" : r.trip_id || r.has_stop ? "planned" : "wish";
  return {
    placeId: r.place_id,
    name: r.name,
    countryCode: r.country_code,
    priority: r.priority as WishPriority | null,
    season: r.season as WishSeason | null,
    year: r.target_year,
    days: r.days,
    budgetCents: r.budget_cents === null ? null : Number(r.budget_cents),
    savedCents: r.saved_cents === null ? null : Number(r.saved_cents),
    activities: r.activities,
    stage,
    wishedOn: r.wished_on,
    plannedOn: r.planned_on,
    trip: r.trip_id ? { id: r.trip_id, title: r.trip_title ?? "", startsOn: r.trip_starts_on } : null,
    visitedOn: visited ? r.first_visited_on : null,
  };
}

/** Tous les souhaits : les lieux « souhait », et ceux qui l'ont été et gardent leur détail (prévus, réalisés). */
export async function listWishes(db: Queryable, today = localDate()): Promise<WishRow[]> {
  const rows = await db.query<Row>(
    `${QUERY} AND (w.place_id IS NOT NULL OR (p.presence = 'wishlist' AND p.first_visited_on IS NULL)) ORDER BY i.title, p.item_id`,
  );
  return rows.rows.flatMap((r) => {
    const wish = toWish(r, today);
    return isWish(r, wish) ? [wish] : [];
  });
}

/** Le souhait d'un lieu, ou null si ce lieu n'en est pas (et n'en a jamais été) un. */
export async function getWish(db: Queryable, placeId: string, today = localDate()): Promise<WishRow | null> {
  if (!z.uuid().safeParse(placeId).success) return null;
  const row = (
    await db.query<Row>(
      `${QUERY} AND p.item_id = $1 AND (w.place_id IS NOT NULL OR (p.presence = 'wishlist' AND p.first_visited_on IS NULL))`,
      [placeId],
    )
  ).rows[0];
  if (!row) return null;
  const wish = toWish(row, today);
  return isWish(row, wish) ? wish : null;
}

/**
 * Chaque souhait encore ouvert comparé à l'agenda (`wish-calendar.ts`). Ce qui « prend » un jour : un autre voyage
 * daté, et un événement de l'agenda de plus d'une journée, non annulé — lu seulement si le module Agenda est allumé.
 * On ne lit que des dates : aucun titre, aucun lieu d'événement ne sort d'ici.
 */
export async function wishesCalendar(
  db: Queryable,
  wishes: readonly WishRow[],
  today = localDate(),
): Promise<{ byPlace: Record<string, WishCalendar>; agendaRead: boolean }> {
  const open = wishes.filter((w) => w.stage === "wish");
  const windows = open.flatMap((w) => {
    const window = wishWindow(w);
    return window && window.to >= today ? [window] : [];
  });
  const agendaRead = await isModuleEnabled(db, "agenda");
  let trips: DayRange[] = [];
  let events: DayRange[] | null = agendaRead ? [] : null;
  if (windows.length) {
    const from = windows.map((w) => w.from).sort()[0]!;
    const to = windows
      .map((w) => w.to)
      .sort()
      .at(-1)!;
    trips = (
      await db.query<DayRange>(
        `SELECT t.starts_on::text AS "from", coalesce(t.ends_on, t.starts_on)::text AS "to"
           FROM trips t JOIN items i ON i.id = t.item_id
          WHERE i.archived_at IS NULL AND t.starts_on IS NOT NULL AND t.starts_on <= $2::date AND coalesce(t.ends_on, t.starts_on) >= $1::date`,
        [from, to],
      )
    ).rows;
    if (agendaRead)
      events = (
        await db.query<DayRange>(
          `SELECT (o.starts_at AT TIME ZONE $3)::date::text AS "from", ((o.ends_at - interval '1 second') AT TIME ZONE $3)::date::text AS "to"
             FROM calendar_occurrences o
             JOIN calendar_events e ON e.item_id = o.event_item_id
             JOIN items i ON i.id = e.item_id
             JOIN calendars cal ON cal.id = e.calendar_id
            WHERE o.ends_at - o.starts_at > interval '24 hours'
              AND o.starts_at < ($2::date + 1)::timestamp AT TIME ZONE $3 AND o.ends_at > $1::date::timestamp AT TIME ZONE $3
              AND i.archived_at IS NULL AND cal.sync_enabled AND cal.removed_at IS NULL
              AND e.sync_state <> 'pending_delete' AND e.status <> 'cancelled'`,
          [from, to, TIME_ZONE],
        )
      ).rows;
  }
  return { byPlace: Object.fromEntries(open.map((w) => [w.placeId, compareWithCalendar(w, today, { trips, events })])), agendaRead };
}
