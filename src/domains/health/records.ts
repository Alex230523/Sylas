import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { isLocalDate, zonedTimeToInstant } from "../../lib/time";
import { createLocalEvent } from "../calendar/events";
import { GENERIC_TITLES } from "./format";
import { HEALTH_CONTEXT, open, seal } from "./secure";

/**
 * Dossier de santé (ADR 0024) : problèmes de santé et leur historique,
 * soignants, rendez-vous médicaux, vaccins. Tout ce qui dit quelque chose est
 * chiffré ; les éléments portent un titre générique.
 *
 * Un rendez-vous peut aller dans Apple Calendar, sous un titre NEUTRE choisi
 * par Alex (« Dentiste », ou simplement « Rendez-vous ») : le motif et les
 * notes restent dans SYLAS, chiffrés.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

const dateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

type RecordTable = "health_conditions" | "health_vaccines" | "health_appointments";

async function deleteRecord(db: Queryable, table: RecordTable, id: string, kind: string, actor: Actor, meta: Meta): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const found = await client.query(`SELECT 1 FROM ${table} WHERE item_id = $1`, [id]);
    if (!found.rowCount) throw new AppError("NOT_FOUND");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "health.record_deleted", target: id, details: { kind }, ...meta });
  });
}

// ── Problèmes de santé ────────────────────────────────────────────────────

export type Condition = {
  id: string;
  title: string;
  notes: string | null;
  status: "active" | "resolved";
  startedOn: string | null;
  endedOn: string | null;
};

export const conditionInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: text(5000),
  status: z.enum(["active", "resolved"]).default("active"),
  startedOn: dateSchema.nullish(),
  endedOn: dateSchema.nullish(),
});

export async function listConditions(db: Queryable, keyring: Keyring): Promise<Condition[]> {
  const rows = await db.query<{
    item_id: string;
    title_enc: string;
    notes_enc: string | null;
    status: Condition["status"];
    started_on: string | null;
    ended_on: string | null;
  }>(
    `SELECT c.item_id, c.title_enc, c.notes_enc, c.status, c.started_on, c.ended_on
       FROM health_conditions c JOIN items i ON i.id = c.item_id
      WHERE i.archived_at IS NULL ORDER BY c.status, c.started_on DESC NULLS LAST, c.created_at DESC`,
  );
  return rows.rows.map((r) => ({
    id: r.item_id,
    title: open(keyring, r.title_enc, HEALTH_CONTEXT.conditionTitle(r.item_id))!,
    notes: open(keyring, r.notes_enc, HEALTH_CONTEXT.conditionNotes(r.item_id)),
    status: r.status,
    startedOn: r.started_on,
    endedOn: r.ended_on,
  }));
}

export async function saveCondition(
  db: Queryable,
  keyring: Keyring,
  id: string | null,
  input: z.input<typeof conditionInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = conditionInputSchema.parse(input);
  if (data.endedOn && data.startedOn && data.endedOn < data.startedOn)
    throw new AppError("INVALID_INPUT", "la fin doit être après le début");
  return withTransaction(db, async (client) => {
    const itemId =
      id ?? (await createItem(client, { kind: "health_record", title: GENERIC_TITLES.condition, contextId: "sante" }, actor)).id;
    const values = [
      itemId,
      seal(keyring, data.title, HEALTH_CONTEXT.conditionTitle(itemId)),
      seal(keyring, data.notes, HEALTH_CONTEXT.conditionNotes(itemId)),
      data.status,
      data.startedOn ?? null,
      data.endedOn ?? null,
    ];
    if (id) {
      const updated = await client.query(
        `UPDATE health_conditions SET title_enc = $2, notes_enc = $3, status = $4, started_on = $5, ended_on = $6 WHERE item_id = $1`,
        values,
      );
      if (!updated.rowCount) throw new AppError("NOT_FOUND");
      await emitEvent(client, { type: "item.updated", actor, itemId, payload: { fields: Object.keys(input) } });
    } else {
      await client.query(
        `INSERT INTO health_conditions (item_id, title_enc, notes_enc, status, started_on, ended_on) VALUES ($1, $2, $3, $4, $5, $6)`,
        values,
      );
    }
    return itemId;
  });
}

export const deleteCondition = (db: Queryable, id: string, actor: Actor, meta: Meta = {}) =>
  deleteRecord(db, "health_conditions", id, "condition", actor, meta);

// ── Vaccins ───────────────────────────────────────────────────────────────

export type Vaccine = { id: string; name: string; givenOn: string; nextDueOn: string | null; notes: string | null };

export const vaccineInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  givenOn: dateSchema,
  nextDueOn: dateSchema.nullish(),
  notes: text(2000),
});

export async function listVaccines(db: Queryable, keyring: Keyring): Promise<Vaccine[]> {
  const rows = await db.query<{
    item_id: string;
    name_enc: string;
    given_on: string;
    next_due_on: string | null;
    notes_enc: string | null;
  }>(
    `SELECT v.item_id, v.name_enc, v.given_on, v.next_due_on, v.notes_enc
       FROM health_vaccines v JOIN items i ON i.id = v.item_id
      WHERE i.archived_at IS NULL ORDER BY v.given_on DESC`,
  );
  return rows.rows.map((r) => ({
    id: r.item_id,
    name: open(keyring, r.name_enc, HEALTH_CONTEXT.vaccineName(r.item_id))!,
    givenOn: r.given_on,
    nextDueOn: r.next_due_on,
    notes: open(keyring, r.notes_enc, HEALTH_CONTEXT.vaccineNotes(r.item_id)),
  }));
}

export async function saveVaccine(
  db: Queryable,
  keyring: Keyring,
  id: string | null,
  input: z.input<typeof vaccineInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = vaccineInputSchema.parse(input);
  if (data.nextDueOn && data.nextDueOn <= data.givenOn) throw new AppError("INVALID_INPUT", "le rappel doit venir après la vaccination");
  return withTransaction(db, async (client) => {
    const itemId = id ?? (await createItem(client, { kind: "health_record", title: GENERIC_TITLES.vaccine, contextId: "sante" }, actor)).id;
    const values = [
      itemId,
      seal(keyring, data.name, HEALTH_CONTEXT.vaccineName(itemId)),
      data.givenOn,
      data.nextDueOn ?? null,
      seal(keyring, data.notes, HEALTH_CONTEXT.vaccineNotes(itemId)),
    ];
    if (id) {
      const updated = await client.query(
        `UPDATE health_vaccines SET name_enc = $2, given_on = $3, next_due_on = $4, notes_enc = $5 WHERE item_id = $1`,
        values,
      );
      if (!updated.rowCount) throw new AppError("NOT_FOUND");
      await emitEvent(client, { type: "item.updated", actor, itemId, payload: { fields: Object.keys(input) } });
    } else {
      await client.query(
        `INSERT INTO health_vaccines (item_id, name_enc, given_on, next_due_on, notes_enc) VALUES ($1, $2, $3, $4, $5)`,
        values,
      );
    }
    return itemId;
  });
}

export const deleteVaccine = (db: Queryable, id: string, actor: Actor, meta: Meta = {}) =>
  deleteRecord(db, "health_vaccines", id, "vaccine", actor, meta);

/** Rappels de vaccin à prévoir (règle « Rappels de vaccin ») : jamais le nom, seulement l'élément et la date. */
export async function vaccinesDueBefore(db: Queryable, until: string): Promise<{ id: string; nextDueOn: string }[]> {
  const rows = await db.query<{ item_id: string; next_due_on: string }>(
    `SELECT v.item_id, v.next_due_on FROM health_vaccines v JOIN items i ON i.id = v.item_id
      WHERE i.archived_at IS NULL AND v.next_due_on IS NOT NULL AND v.next_due_on <= $1`,
    [until],
  );
  return rows.rows.map((r) => ({ id: r.item_id, nextDueOn: r.next_due_on }));
}

// ── Soignants ─────────────────────────────────────────────────────────────

export type Practitioner = { personId: string; name: string; specialty: string | null };

export async function listPractitioners(db: Queryable, keyring: Keyring): Promise<Practitioner[]> {
  const rows = await db.query<{ person_item_id: string; title: string; specialty_enc: string | null }>(
    `SELECT p.person_item_id, i.title, p.specialty_enc FROM health_practitioners p JOIN items i ON i.id = p.person_item_id
      WHERE i.archived_at IS NULL ORDER BY lower(i.title)`,
  );
  return rows.rows.map((r) => ({
    personId: r.person_item_id,
    name: r.title,
    specialty: open(keyring, r.specialty_enc, HEALTH_CONTEXT.practitionerSpecialty(r.person_item_id)),
  }));
}

export const practitionerInputSchema = z.object({ personId: z.uuid(), specialty: text(120) });

/** Marque une personne du CRM comme soignant (sa spécialité reste chiffrée). */
export async function savePractitioner(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof practitionerInputSchema>,
  actor: Actor,
): Promise<void> {
  const data = practitionerInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const person = await client.query(`SELECT 1 FROM items WHERE id = $1 AND kind = 'person' AND archived_at IS NULL`, [data.personId]);
    if (!person.rowCount) throw new AppError("NOT_FOUND", "personne introuvable dans les contacts");
    await client.query(
      `INSERT INTO health_practitioners (person_item_id, specialty_enc) VALUES ($1, $2)
       ON CONFLICT (person_item_id) DO UPDATE SET specialty_enc = EXCLUDED.specialty_enc`,
      [data.personId, seal(keyring, data.specialty, HEALTH_CONTEXT.practitionerSpecialty(data.personId))],
    );
    await emitEvent(client, { type: "item.updated", actor, itemId: data.personId, payload: { fields: ["practitioner"] } });
  });
}

export async function removePractitioner(db: Queryable, personId: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(personId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const deleted = await client.query(`DELETE FROM health_practitioners WHERE person_item_id = $1`, [personId]);
    if (!deleted.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "item.updated", actor, itemId: personId, payload: { fields: ["practitioner"] } });
  });
}

// ── Rendez-vous médicaux ──────────────────────────────────────────────────

export type Appointment = {
  id: string;
  startsAt: Date;
  practitioner: { id: string; name: string } | null;
  reason: string | null;
  notes: string | null;
  eventId: string | null;
};

export const appointmentInputSchema = z.object({
  date: dateSchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM"),
  durationMinutes: z.number().int().min(5).max(600).default(30),
  practitionerId: z.uuid().nullish(),
  reason: text(500),
  notes: text(5000),
  /** Titre NEUTRE dans Apple Calendar ; absent = pas d'événement dans l'agenda. */
  calendarTitle: z.string().trim().min(1).max(120).nullish(),
});

export async function listAppointments(db: Queryable, keyring: Keyring): Promise<Appointment[]> {
  const rows = await db.query<{
    item_id: string;
    starts_at: Date;
    practitioner_item_id: string | null;
    practitioner_name: string | null;
    reason_enc: string | null;
    notes_enc: string | null;
    event_item_id: string | null;
  }>(
    `SELECT a.item_id, a.starts_at, a.practitioner_item_id, p.title AS practitioner_name, a.reason_enc, a.notes_enc, a.event_item_id
       FROM health_appointments a JOIN items i ON i.id = a.item_id LEFT JOIN items p ON p.id = a.practitioner_item_id
      WHERE i.archived_at IS NULL ORDER BY a.starts_at DESC LIMIT 200`,
  );
  return rows.rows.map((r) => ({
    id: r.item_id,
    startsAt: r.starts_at,
    practitioner: r.practitioner_item_id ? { id: r.practitioner_item_id, name: r.practitioner_name! } : null,
    reason: open(keyring, r.reason_enc, HEALTH_CONTEXT.appointmentReason(r.item_id)),
    notes: open(keyring, r.notes_enc, HEALTH_CONTEXT.appointmentNotes(r.item_id)),
    eventId: r.event_item_id,
  }));
}

export async function createAppointment(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof appointmentInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = appointmentInputSchema.parse(input);
  const startsAt = zonedTimeToInstant(data.date, data.time);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      { kind: "health_record", title: GENERIC_TITLES.appointment, contextId: "sante", occurredAt: startsAt },
      actor,
    );
    let eventId: string | null = null;
    if (data.calendarTitle) {
      // Le titre est celui qu'Alex a choisi pour l'agenda ; aucune note n'y part.
      const event = await createLocalEvent(
        client,
        {
          title: data.calendarTitle,
          startDate: data.date,
          startTime: data.time,
          durationMinutes: data.durationMinutes,
          contextId: "sante",
        },
        actor,
      );
      eventId = event.id;
      await linkItems(client, { fromItemId: item.id, toItemId: event.id, relation: "related" }, actor);
    }
    if (data.practitionerId) await linkItems(client, { fromItemId: item.id, toItemId: data.practitionerId, relation: "involves" }, actor);
    await client.query(
      `INSERT INTO health_appointments (item_id, starts_at, practitioner_item_id, reason_enc, notes_enc, event_item_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        item.id,
        startsAt,
        data.practitionerId ?? null,
        seal(keyring, data.reason, HEALTH_CONTEXT.appointmentReason(item.id)),
        seal(keyring, data.notes, HEALTH_CONTEXT.appointmentNotes(item.id)),
        eventId,
      ],
    );
    return item.id;
  });
}

export const appointmentNotesSchema = z.object({ reason: text(500), notes: text(5000) });

/** Après le rendez-vous : ce qui a été dit (chiffré). */
export async function updateAppointmentNotes(
  db: Queryable,
  keyring: Keyring,
  id: string,
  input: z.input<typeof appointmentNotesSchema>,
  actor: Actor,
): Promise<void> {
  const data = appointmentNotesSchema.parse(input);
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const updated = await client.query(`UPDATE health_appointments SET reason_enc = $2, notes_enc = $3 WHERE item_id = $1`, [
      id,
      seal(keyring, data.reason, HEALTH_CONTEXT.appointmentReason(id)),
      seal(keyring, data.notes, HEALTH_CONTEXT.appointmentNotes(id)),
    ]);
    if (!updated.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: ["notes"] } });
  });
}

export const deleteAppointment = (db: Queryable, id: string, actor: Actor, meta: Meta = {}) =>
  deleteRecord(db, "health_appointments", id, "appointment", actor, meta);
