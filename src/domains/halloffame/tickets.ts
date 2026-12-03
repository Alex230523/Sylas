import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { isLocalDate, localDate, zonedTimeToInstant } from "../../lib/time";
import { countryCodeSchema, personalContextId } from "../travel/places";
import { tripsCovering } from "../travel/trips";
import { TICKET_CATEGORIES, type TicketCategory } from "./format";

/**
 * Billets (élément `ticket`, ADR 0031) : ciné, concerts, matchs, vols,
 * trains, hôtels… Un billet daté pendant un voyage s'y rattache seul. Les
 * heures sont celles de Bruxelles, comme l'agenda ; la référence de
 * réservation n'est jamais recopiée (elle reste dans le mail d'origine).
 */
export type Ticket = {
  id: string;
  title: string;
  category: TicketCategory;
  venue: string | null;
  city: string | null;
  countryCode: string | null;
  placeId: string | null;
  startsOn: string;
  startsAt: Date | null;
  endsOn: string | null;
  endsAt: Date | null;
  priceCents: number | null;
  currency: string | null;
  tripId: string | null;
  tripTitle: string | null;
  eventItemId: string | null;
  mailItemId: string | null;
  source: "manual" | "mail";
  notes: string | null;
  createdAt: Date;
};

type TicketRow = {
  item_id: string;
  title: string;
  category: TicketCategory;
  venue: string | null;
  city: string | null;
  country_code: string | null;
  place_id: string | null;
  starts_on: string;
  starts_at: Date | null;
  ends_on: string | null;
  ends_at: Date | null;
  price_cents: string | null;
  currency: string | null;
  trip_id: string | null;
  trip_title: string | null;
  event_item_id: string | null;
  mail_item_id: string | null;
  source: "manual" | "mail";
  notes: string | null;
  created_at: Date;
};

const SELECT = `
  SELECT k.item_id, i.title, k.category, k.venue, k.city, k.country_code, k.place_id, k.starts_on::text, k.starts_at,
         k.ends_on::text, k.ends_at, k.price_cents::text, k.currency, ti.id AS trip_id, ti.title AS trip_title,
         k.event_item_id, k.mail_item_id, k.source, k.notes, i.created_at
    FROM tickets k
    JOIN items i ON i.id = k.item_id
    LEFT JOIN items ti ON ti.id = k.trip_id AND ti.archived_at IS NULL`;

function toTicket(r: TicketRow): Ticket {
  return {
    id: r.item_id,
    title: r.title,
    category: r.category,
    venue: r.venue,
    city: r.city,
    countryCode: r.country_code,
    placeId: r.place_id,
    startsOn: r.starts_on,
    startsAt: r.starts_at,
    endsOn: r.ends_on,
    endsAt: r.ends_at,
    priceCents: r.price_cents === null ? null : Number(r.price_cents),
    currency: r.currency,
    tripId: r.trip_id,
    tripTitle: r.trip_title,
    eventItemId: r.event_item_id,
    mailItemId: r.mail_item_id,
    source: r.source,
    notes: r.notes,
    createdAt: r.created_at,
  };
}

const date = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const ticketFields = {
  title: z.string().trim().min(1).max(200),
  category: z.enum(TICKET_CATEGORIES),
  venue: optionalText(200),
  city: optionalText(160),
  countryCode: countryCodeSchema.nullish(),
  startsOn: date,
  startsTime: time.nullish(),
  endsOn: date.nullish(),
  endsTime: time.nullish(),
  /** Prix payé, en euros (ou dans la devise du billet). */
  price: z.number().min(0).max(1_000_000).nullish(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "devise à trois lettres (EUR)")
    .default("EUR"),
  tripId: z.uuid().nullish(),
  notes: optionalText(2000),
};

const inOrder = (t: { startsOn: string; endsOn?: string | null }) => !t.endsOn || t.startsOn <= t.endsOn;

export const ticketInputSchema = z
  .object(ticketFields)
  .refine(inOrder, { message: "la fin suit le début", path: ["endsOn"] })
  .refine((t) => !t.endsTime || Boolean(t.endsOn) || Boolean(t.startsTime), {
    message: "une heure de fin demande un jour",
    path: ["endsTime"],
  });

export type TicketInput = z.input<typeof ticketInputSchema>;

const instant = (day: string | null | undefined, clock: string | null | undefined) =>
  day && clock ? zonedTimeToInstant(day, clock) : null;
const cents = (amount: number | null | undefined) => (amount === null || amount === undefined ? null : Math.round(amount * 100));

async function assertTrip(db: Queryable, tripId: string): Promise<void> {
  const item = await getItem(db, tripId);
  if (!item || item.kind !== "trip" || item.archived_at) throw new AppError("NOT_FOUND", "voyage introuvable");
}

export async function getTicket(db: Queryable, id: string): Promise<Ticket | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<TicketRow>(`${SELECT} WHERE k.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toTicket(row) : null;
}

/**
 * Range un billet. Sans voyage choisi, il rejoint le voyage en cours à ses
 * dates s'il y en a un. `mailItemId` : le mail de réservation d'où il vient
 * (lien « Créé depuis »).
 */
export async function createTicket(
  db: Queryable,
  input: TicketInput,
  actor: Actor,
  options: { source?: "manual" | "mail"; mailItemId?: string | null; eventItemId?: string | null; placeId?: string | null } = {},
): Promise<string> {
  const data = ticketInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    let tripId = data.tripId ?? null;
    if (tripId) await assertTrip(client, tripId);
    else tripId = (await tripsCovering(client, data.startsOn, data.endsOn ?? data.startsOn))[0]?.id ?? null;
    const startsAt = instant(data.startsOn, data.startsTime);
    const item = await createItem(
      client,
      {
        kind: "ticket",
        title: data.title,
        contextId: await personalContextId(client),
        metadata: { module: "hall-of-fame" },
        occurredAt: startsAt ?? new Date(`${data.startsOn}T12:00:00Z`),
      },
      actor,
    );
    const priceCents = cents(data.price);
    await client.query(
      `INSERT INTO tickets (item_id, category, venue, city, country_code, place_id, starts_on, starts_at, ends_on, ends_at,
                            price_cents, currency, trip_id, event_item_id, mail_item_id, source, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
      [
        item.id,
        data.category,
        data.venue,
        data.city,
        data.countryCode ?? null,
        options.placeId ?? null,
        data.startsOn,
        startsAt,
        data.endsOn ?? null,
        instant(data.endsOn ?? data.startsOn, data.endsTime),
        priceCents,
        priceCents === null ? null : data.currency,
        tripId,
        options.eventItemId ?? null,
        options.mailItemId ?? null,
        options.source ?? "manual",
        data.notes,
      ],
    );
    if (options.mailItemId) await linkItems(client, { fromItemId: item.id, toItemId: options.mailItemId, relation: "created_from" }, actor);
    await emitEvent(client, {
      type: "hof.ticket_filed",
      actor,
      itemId: item.id,
      payload: { category: data.category, source: options.source ?? "manual" },
    });
    return item.id;
  });
}

export const ticketPatchSchema = z
  .object({
    title: ticketFields.title.optional(),
    category: ticketFields.category.optional(),
    venue: ticketFields.venue.optional(),
    city: ticketFields.city.optional(),
    countryCode: countryCodeSchema.nullable().optional(),
    startsOn: date.optional(),
    startsTime: time.nullable().optional(),
    endsOn: date.nullable().optional(),
    endsTime: time.nullable().optional(),
    price: z.number().min(0).max(1_000_000).nullable().optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    tripId: z.uuid().nullable().optional(),
    notes: optionalText(2000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export async function updateTicket(db: Queryable, id: string, patch: z.input<typeof ticketPatchSchema>, actor: Actor): Promise<void> {
  const data = ticketPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = await getTicket(client, id);
    if (!current) throw new AppError("NOT_FOUND", "billet introuvable");
    if (data.tripId) await assertTrip(client, data.tripId);
    const clockOf = (at: Date | null) =>
      at
        ? new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Brussels" }).format(at)
        : null;
    const startsOn = data.startsOn ?? current.startsOn;
    const startsTime = data.startsTime === undefined ? clockOf(current.startsAt) : data.startsTime;
    const endsOn = data.endsOn === undefined ? current.endsOn : data.endsOn;
    const endsTime = data.endsTime === undefined ? clockOf(current.endsAt) : data.endsTime;
    if (endsOn && endsOn < startsOn) throw new AppError("INVALID_INPUT", "la fin suit le début");
    const priceCents = data.price === undefined ? current.priceCents : cents(data.price);
    const next = {
      category: data.category ?? current.category,
      venue: data.venue === undefined ? current.venue : data.venue,
      city: data.city === undefined ? current.city : data.city,
      countryCode: data.countryCode === undefined ? current.countryCode : data.countryCode,
      startsOn,
      startsAt: instant(startsOn, startsTime),
      endsOn,
      endsAt: instant(endsOn ?? startsOn, endsTime),
      priceCents,
      currency: priceCents === null ? null : (data.currency ?? current.currency ?? "EUR"),
      tripId: data.tripId === undefined ? current.tripId : data.tripId,
      notes: data.notes === undefined ? current.notes : data.notes,
    };
    const fields = await updateItem(
      client,
      id,
      { title: data.title, occurredAt: next.startsAt ?? new Date(`${next.startsOn}T12:00:00Z`) },
      actor,
      { emit: false },
    );
    for (const key of Object.keys(next) as (keyof typeof next)[]) {
      const before = (current as Record<string, unknown>)[key];
      const after = next[key];
      const same =
        before instanceof Date || after instanceof Date
          ? (before as Date | null)?.getTime() === (after as Date | null)?.getTime()
          : before === after;
      if (!same) fields.push(key);
    }
    const changed = fields.filter((f) => f !== "occurredAt");
    if (!changed.length) return;
    await client.query(
      `UPDATE tickets SET category = $2, venue = $3, city = $4, country_code = $5, starts_on = $6, starts_at = $7, ends_on = $8, ends_at = $9,
              price_cents = $10, currency = $11, trip_id = $12, notes = $13
        WHERE item_id = $1`,
      [
        id,
        next.category,
        next.venue,
        next.city,
        next.countryCode,
        next.startsOn,
        next.startsAt,
        next.endsOn,
        next.endsAt,
        next.priceCents,
        next.currency,
        next.tripId,
        next.notes,
      ],
    );
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: changed } });
  });
}

export async function removeTicket(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getTicket(client, id))) throw new AppError("NOT_FOUND", "billet introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "hof.ticket_removed", target: id });
  });
}

export const ticketFilterSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional().catch(undefined),
  category: z.enum(TICKET_CATEGORIES).optional().catch(undefined),
  when: z.enum(["a-venir", "passes"]).optional().catch(undefined),
});

/** Billets non retirés : à venir dans l'ordre, passés du plus récent au plus ancien. */
export async function listTickets(
  db: Queryable,
  filter: Partial<Record<keyof z.infer<typeof ticketFilterSchema>, unknown>> & { tripId?: string; limit?: number } = {},
  today = localDate(),
): Promise<Ticket[]> {
  const f = ticketFilterSchema.parse(filter);
  const where = ["i.archived_at IS NULL"];
  const params: unknown[] = [];
  const param = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (f.year) where.push(`k.starts_on BETWEEN ${param(`${f.year}-01-01`)}::date AND ${param(`${f.year}-12-31`)}::date`);
  if (f.category) where.push(`k.category = ${param(f.category)}`);
  if (f.when === "a-venir") where.push(`coalesce(k.ends_on, k.starts_on) >= ${param(today)}::date`);
  if (f.when === "passes") where.push(`coalesce(k.ends_on, k.starts_on) < ${param(today)}::date`);
  if (filter.tripId) where.push(`k.trip_id = ${param(z.uuid().safeParse(filter.tripId).success ? filter.tripId : null)}::uuid`);
  const order = f.when === "a-venir" ? "k.starts_on, k.starts_at NULLS LAST" : "k.starts_on DESC, k.starts_at DESC NULLS LAST";
  const rows = await db.query<TicketRow>(
    `${SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order}, k.item_id LIMIT ${param(Math.min(Math.max(filter.limit ?? 500, 1), 2000))}`,
    params,
  );
  return rows.rows.map(toTicket);
}

/** Billets par catégorie entre deux jours (bornes comprises) : récap et objectifs. */
export async function ticketCountsBetween(db: Queryable, from: string, to: string): Promise<Partial<Record<TicketCategory, number>>> {
  const rows = await db.query<{ category: TicketCategory; n: number }>(
    `SELECT k.category, count(*)::int AS n FROM tickets k JOIN items i ON i.id = k.item_id
      WHERE i.archived_at IS NULL AND k.starts_on BETWEEN $1::date AND $2::date GROUP BY k.category`,
    [from, to],
  );
  return Object.fromEntries(rows.rows.map((r) => [r.category, r.n]));
}

/** Années qui ont au moins un billet (filtre de la page). */
export async function ticketYears(db: Queryable): Promise<number[]> {
  return (
    await db.query<{ year: number }>(
      `SELECT DISTINCT extract(year FROM k.starts_on)::int AS year FROM tickets k JOIN items i ON i.id = k.item_id
        WHERE i.archived_at IS NULL ORDER BY 1 DESC`,
    )
  ).rows.map((r) => r.year);
}
