import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import { isModuleEnabled } from "../../lib/modules/settings";
import { isLocalDate } from "../../lib/time";
import { listCalendars } from "../calendar/calendars";
import { createLocalEvent } from "../calendar/events";
import { isImportableAttachment } from "../documents/format";
import { requestMailImport } from "../documents/imports";
import { getMailDetail } from "../mail/inbox";
import { countryCodeFromName, isCountryCode } from "../travel/countries";
import { personalContextId } from "../travel/places";
import { createTrip, getTrip, tripsCovering } from "../travel/trips";
import { ticketLabel, TICKET_CATEGORIES, TRAVEL_TICKETS, type TicketCategory } from "./format";
import { createTicket } from "./tickets";

/**
 * « Réservation → tout se range » (ADR 0031).
 *
 * 1. Un mail trié « billet » est mis en file (`booking_extractions`).
 * 2. Le worker le fait lire par Claude Haiku, SANS outil : le mail est un
 *    contenu extérieur, il ne peut rien déclencher. La réponse est validée.
 * 3. SYLAS en fait une PROPOSITION (`file_booking`), décrite par lui-même.
 * 4. Au clic d'Alex sur « Valider » : billet, événement dans l'agenda, voyage
 *    créé ou rejoint, PDF rangés dans Documents — tout ou rien.
 */
export type BookingDraft = {
  isBooking: boolean;
  category: TicketCategory;
  title: string;
  venue: string | null;
  city: string | null;
  country: string | null;
  startsOn: string | null;
  startsTime: string | null;
  endsOn: string | null;
  endsTime: string | null;
  price: number | null;
  currency: string | null;
  /** Ville ou pays de destination d'un voyage (vol, hôtel). */
  destination: string | null;
};

const date = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM");
const text = (max: number) => z.string().trim().min(1).max(max).nullable().default(null);

export const fileBookingSchema = z.object({
  mailItemId: z.uuid(),
  ticket: z
    .object({
      title: z.string().trim().min(1).max(200),
      category: z.enum(TICKET_CATEGORIES),
      venue: text(200),
      city: text(160),
      countryCode: z.string().refine(isCountryCode, "pays inconnu").nullable().default(null),
      startsOn: date,
      startsTime: time.nullable().default(null),
      endsOn: date.nullable().default(null),
      endsTime: time.nullable().default(null),
      price: z.number().min(0).max(1_000_000).nullable().default(null),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .nullable()
        .default(null),
    })
    .refine((t) => !t.endsOn || t.startsOn <= t.endsOn, { message: "la fin suit le début", path: ["endsOn"] }),
  trip: z
    .discriminatedUnion("mode", [
      z.object({ mode: z.literal("none") }),
      z.object({ mode: z.literal("existing"), tripId: z.uuid() }),
      z.object({ mode: z.literal("new"), title: z.string().trim().min(1).max(200), destination: text(200), startsOn: date, endsOn: date }),
    ])
    .default({ mode: "none" }),
  calendar: z.boolean().default(true),
  attachmentIds: z.array(z.string().min(1).max(2000)).max(3).default([]),
});

export type FileBooking = z.infer<typeof fileBookingSchema>;

/** Un voyage naît d'un vol, d'un bateau ou d'un hôtel ; d'un train, d'un bus ou d'une location seulement sur plusieurs jours. */
export function bookingStartsTrip(category: TicketCategory, startsOn: string, endsOn: string | null): boolean {
  if (!TRAVEL_TICKETS.includes(category)) return false;
  if (category === "flight" || category === "boat" || category === "hotel") return true;
  return Boolean(endsOn && endsOn > startsOn);
}

/**
 * La proposition faite à Alex, à partir de ce que Claude a lu (déjà validé).
 * Retourne null si la lecture ne donne pas de quoi ranger un billet.
 */
export async function proposeFileBooking(db: Queryable, mailItemId: string, draft: BookingDraft): Promise<FileBooking | null> {
  if (!draft.isBooking || !draft.startsOn || !isLocalDate(draft.startsOn) || !draft.title.trim()) return null;
  const endsOn = draft.endsOn && isLocalDate(draft.endsOn) && draft.endsOn >= draft.startsOn ? draft.endsOn : null;
  const covering = await tripsCovering(db, draft.startsOn, endsOn ?? draft.startsOn);
  const where = draft.destination?.trim() || draft.city?.trim() || null;
  const trip: FileBooking["trip"] = covering[0]
    ? { mode: "existing", tripId: covering[0].id }
    : where && bookingStartsTrip(draft.category, draft.startsOn, endsOn)
      ? {
          mode: "new",
          title: `Voyage à ${where}`.slice(0, 200),
          destination: where.slice(0, 200),
          startsOn: draft.startsOn,
          endsOn: endsOn ?? draft.startsOn,
        }
      : { mode: "none" };
  const mail = await getMailDetail(db, mailItemId);
  if (!mail) return null;
  const attachmentIds = (await isModuleEnabled(db, "documents"))
    ? mail.attachments
        .filter((a) => (a.mimeType === "application/pdf" || /\.pdf$/i.test(a.filename)) && isImportableAttachment(a))
        .slice(0, 3)
        .map((a) => a.id)
    : [];
  const calendar = (await listCalendars(db)).some((c) => c.writable && c.syncEnabled);
  return fileBookingSchema.parse({
    mailItemId,
    ticket: {
      title: draft.title.trim().slice(0, 200),
      category: draft.category,
      venue: draft.venue?.trim().slice(0, 200) || null,
      city: draft.city?.trim().slice(0, 160) || null,
      countryCode: countryCodeFromName(draft.country),
      startsOn: draft.startsOn,
      startsTime: draft.startsTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(draft.startsTime) ? draft.startsTime : null,
      endsOn,
      endsTime: draft.endsTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(draft.endsTime) ? draft.endsTime : null,
      price: draft.price !== null && draft.price >= 0 && draft.price <= 1_000_000 ? Math.round(draft.price * 100) / 100 : null,
      currency:
        draft.price !== null && draft.currency && /^[A-Z]{3}$/.test(draft.currency) ? draft.currency : draft.price !== null ? "EUR" : null,
    },
    trip,
    calendar,
    attachmentIds,
  });
}

const DAY = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** La phrase montrée à Alex, écrite par SYLAS à partir des paramètres validés (jamais du texte de l'IA). */
export async function describeFileBooking(db: Queryable, payload: FileBooking): Promise<string> {
  const p = fileBookingSchema.parse(payload);
  const when = `${DAY.format(new Date(`${p.ticket.startsOn}T12:00:00Z`))}${p.ticket.startsTime ? ` à ${p.ticket.startsTime.replace(":", " h ")}` : ""}`;
  const parts: string[] = [];
  if (p.calendar) parts.push("agenda");
  if (p.trip.mode === "existing") {
    const trip = await getTrip(db, p.trip.tripId);
    parts.push(trip ? `voyage « ${trip.title} »` : "voyage existant");
  }
  if (p.trip.mode === "new") parts.push(`nouveau voyage « ${p.trip.title} »`);
  if (p.attachmentIds.length)
    parts.push(p.attachmentIds.length > 1 ? `${p.attachmentIds.length} PDF dans Documents` : "PDF dans Documents");
  return `Ranger le billet « ${p.ticket.title} » (${ticketLabel(p.ticket.category).toLowerCase()}, ${when})${parts.length ? ` : ${parts.join(", ")}` : ""}`;
}

/**
 * Exécute la proposition validée par Alex, dans la transaction de la
 * validation : tout est créé, ou rien. Retourne le billet.
 */
export async function fileBooking(db: Queryable, keyring: Keyring, raw: unknown, actor: Actor): Promise<string> {
  const p = fileBookingSchema.parse(raw);
  return withTransaction(db, async (client) => {
    const already = await client.query(
      `SELECT 1 FROM tickets k JOIN items i ON i.id = k.item_id WHERE k.mail_item_id = $1 AND i.archived_at IS NULL`,
      [p.mailItemId],
    );
    if (already.rowCount) throw new AppError("CONFLICT", "ce billet est déjà rangé");
    if (!(await getMailDetail(client, p.mailItemId))) throw new AppError("NOT_FOUND", "mail de réservation introuvable");

    let tripId: string | null = null;
    if (p.trip.mode === "existing") {
      if (!(await getTrip(client, p.trip.tripId))) throw new AppError("NOT_FOUND", "le voyage proposé n'existe plus");
      tripId = p.trip.tripId;
    } else if (p.trip.mode === "new") {
      // Entre la proposition et le clic, Alex a peut-être créé ce voyage lui-même.
      tripId =
        (await tripsCovering(client, p.trip.startsOn, p.trip.endsOn))[0]?.id ??
        (await createTrip(
          client,
          { title: p.trip.title, destination: p.trip.destination, startsOn: p.trip.startsOn, endsOn: p.trip.endsOn, checklist: true },
          actor,
        ));
    }

    let eventItemId: string | null = null;
    if (p.calendar) {
      const location = [p.ticket.venue, p.ticket.city].filter(Boolean).join(", ") || null;
      // Une fin le même jour avant le début (vol de nuit mal lu) : on garde une durée par défaut plutôt que d'échouer.
      const endsTime =
        p.ticket.startsTime && p.ticket.endsTime && !p.ticket.endsOn && p.ticket.endsTime <= p.ticket.startsTime ? null : p.ticket.endsTime;
      const event = await createLocalEvent(
        client,
        {
          title: p.ticket.title,
          contextId: await personalContextId(client),
          location,
          allDay: !p.ticket.startsTime,
          startDate: p.ticket.startsOn,
          startTime: p.ticket.startsTime,
          endDate: p.ticket.endsOn ?? (endsTime ? p.ticket.startsOn : null),
          endTime: p.ticket.startsTime ? endsTime : null,
          durationMinutes: p.ticket.startsTime && !endsTime ? 120 : null,
        },
        actor,
      );
      eventItemId = event.id;
    }

    const ticketId = await createTicket(
      client,
      {
        title: p.ticket.title,
        category: p.ticket.category,
        venue: p.ticket.venue,
        city: p.ticket.city,
        countryCode: p.ticket.countryCode,
        startsOn: p.ticket.startsOn,
        startsTime: p.ticket.startsTime,
        endsOn: p.ticket.endsOn,
        endsTime: p.ticket.endsTime,
        price: p.ticket.price,
        currency: p.ticket.currency ?? "EUR",
        tripId,
      },
      actor,
      { source: "mail", mailItemId: p.mailItemId, eventItemId },
    );
    if (eventItemId) await linkItems(client, { fromItemId: ticketId, toItemId: eventItemId, relation: "related" }, actor);

    for (const attachmentId of p.attachmentIds) {
      try {
        await requestMailImport(
          client,
          keyring,
          { mailItemId: p.mailItemId, attachmentId, category: "autre", title: `Billet — ${p.ticket.title}`.slice(0, 200) },
          actor,
        );
      } catch (error) {
        // Déjà rangé à la main depuis la fiche du mail : rien à refaire.
        if (!(error instanceof AppError && error.code === "CONFLICT")) throw error;
      }
    }
    return ticketId;
  });
}

// ── File des mails « billet » à lire ───────────────────────────────────

export const MAX_BOOKING_ATTEMPTS = 5;

/** Met un mail « billet » en file (une fois par mail). */
export async function queueBookingRead(db: Queryable, mailItemId: string): Promise<boolean> {
  const inserted = await db.query(`INSERT INTO booking_extractions (mail_item_id) VALUES ($1) ON CONFLICT (mail_item_id) DO NOTHING`, [
    mailItemId,
  ]);
  return Boolean(inserted.rowCount);
}

export async function pendingBookingReads(db: Queryable, limit = 10): Promise<string[]> {
  return (
    await db.query<{ mail_item_id: string }>(
      `SELECT b.mail_item_id FROM booking_extractions b JOIN items i ON i.id = b.mail_item_id
        WHERE b.status = 'pending' AND b.attempts < $1 AND i.archived_at IS NULL
        ORDER BY b.created_at LIMIT $2`,
      [MAX_BOOKING_ATTEMPTS, limit],
    )
  ).rows.map((r) => r.mail_item_id);
}

export type BookingReadOutcome =
  | { status: "proposed"; extracted: BookingDraft; proposalId: string; model: string }
  | { status: "not_booking"; extracted: BookingDraft | null; model: string | null }
  | { status: "retry"; error: string }
  | { status: "failed"; error: string };

/**
 * Résultat d'une lecture. Une erreur passagère (« retry ») laisse le mail en
 * file jusqu'à cinq essais, puis il passe « échec » (Alex range le billet à la main).
 */
export async function recordBookingRead(db: Queryable, mailItemId: string, outcome: BookingReadOutcome, actor: Actor): Promise<void> {
  if (outcome.status === "retry" || outcome.status === "failed") {
    const { status, error } = outcome;
    await withTransaction(db, async (client) => {
      const row = (
        await client.query<{ status: string }>(
          `UPDATE booking_extractions SET attempts = attempts + 1, error = $2,
                  status = CASE WHEN $3 OR attempts + 1 >= $4 THEN 'failed' ELSE 'pending' END
            WHERE mail_item_id = $1 RETURNING status`,
          [mailItemId, error.slice(0, 300), status === "failed", MAX_BOOKING_ATTEMPTS],
        )
      ).rows[0];
      if (row?.status === "failed")
        await emitEvent(client, { type: "hof.booking_read", actor, itemId: mailItemId, payload: { outcome: "failed" } });
    });
    return;
  }
  const done = outcome;
  await withTransaction(db, async (client) => {
    await client.query(
      `UPDATE booking_extractions SET status = $2, extracted = $3, proposal_id = $4, model = $5, error = NULL, attempts = attempts + 1
        WHERE mail_item_id = $1`,
      [
        mailItemId,
        done.status,
        done.extracted ? JSON.stringify(done.extracted) : null,
        done.status === "proposed" ? done.proposalId : null,
        done.model,
      ],
    );
    await emitEvent(client, { type: "hof.booking_read", actor, itemId: mailItemId, payload: { outcome: done.status } });
  });
}

/** État de la lecture d'un mail (fiche du mail : « proposition en attente », « déjà rangé »). */
export async function bookingReadFor(
  db: Queryable,
  mailItemId: string,
): Promise<{ status: "pending" | "proposed" | "not_booking" | "failed"; proposalId: string | null; ticketId: string | null } | null> {
  const row = (
    await db.query<{ status: "pending" | "proposed" | "not_booking" | "failed"; proposal_id: string | null; ticket_id: string | null }>(
      `SELECT b.status, b.proposal_id,
              (SELECT k.item_id FROM tickets k JOIN items i ON i.id = k.item_id WHERE k.mail_item_id = b.mail_item_id AND i.archived_at IS NULL) AS ticket_id
         FROM booking_extractions b WHERE b.mail_item_id = $1`,
      [mailItemId],
    )
  ).rows[0];
  return row ? { status: row.status, proposalId: row.proposal_id, ticketId: row.ticket_id } : null;
}
