import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { eventAttendees, type AttendeeReply } from "./ics";

/**
 * Participants d'un événement, occurrence par occurrence (Communication V7, C8).
 *
 * Trois informations indépendantes : la réponse à l'invitation, la présence effective et la rencontre.
 * Une invitation acceptée, un mail collectif ou un même groupe ne font jamais une présence ; une présence
 * ne fait une rencontre que si Alex confirme avoir croisé la personne SUR PLACE (un appel vidéo reste un
 * échange à distance). Une série récurrente n'est jamais marquée en entier. Rien n'est écrit chez le
 * fournisseur du calendrier : ni réponse, ni invité, ni destinataire.
 */
export const INVITATIONS = ["none", "invited", "accepted", "declined", "tentative", "no_reply"] as const;
export const PRESENCES = ["unknown", "suggested", "onsite", "remote", "absent"] as const;
export const ENCOUNTERS = ["unknown", "met", "not_met"] as const;

export const participationInput = z
  .strictObject({
    eventId: z.uuid(),
    occurrenceStart: z.iso.datetime({ offset: true }),
    personId: z.uuid().optional(),
    mentionId: z.uuid().optional(),
    invitation: z.enum(INVITATIONS).optional(),
    presence: z.enum(PRESENCES).optional(),
    met: z.enum(ENCOUNTERS).optional(),
    source: z.enum(["manual", "calendar", "suggestion", "import"]).default("manual"),
  })
  .refine((d) => Boolean(d.personId) !== Boolean(d.mentionId), "Une personne ou une mention, pas les deux.");

export type Participation = {
  personId: string | null;
  mentionId: string | null;
  label: string;
  invitation: (typeof INVITATIONS)[number];
  presence: (typeof PRESENCES)[number];
  met: (typeof ENCOUNTERS)[number];
  source: string;
};

/**
 * Consigner la participation d'une personne à UNE occurrence (sans lui envoyer d'invitation). Un champ
 * absent garde sa valeur. Croisée suppose présente sur place ; une présence retirée retire la rencontre.
 */
export async function setParticipation(db: Queryable, input: z.input<typeof participationInput>, actor: Actor) {
  const data = participationInput.parse(input);
  return withTransaction(db, async (client) => {
    const start = new Date(data.occurrenceStart);
    const occurrence = await client.query<{ status: string }>(
      `SELECT e.status FROM calendar_events e WHERE e.item_id = $1 AND (e.starts_at = $2
          OR EXISTS (SELECT 1 FROM calendar_occurrences o WHERE o.event_item_id = e.item_id AND o.starts_at = $2))`,
      [data.eventId, start],
    );
    if (!occurrence.rowCount) throw new AppError("NOT_FOUND", "Cette occurrence de l'événement est introuvable.");
    // Un événement annulé n'a eu lieu pour personne : on peut y noter une absence, jamais une présence.
    if (
      occurrence.rows[0]!.status === "cancelled" &&
      (data.presence === "onsite" || data.presence === "remote" || data.presence === "suggested" || data.met === "met")
    )
      throw new AppError("INVALID_INPUT", "Cet événement est annulé : on n'y consigne pas de présence.");
    const key = data.personId ? "person_item_id" : "mention_id";
    const current = (
      await client.query<Participation & { id: string }>(
        `SELECT id, invitation, presence, met FROM calendar_participants WHERE event_item_id = $1 AND occurrence_start = $2 AND ${key} = $3 FOR UPDATE`,
        [data.eventId, start, data.personId ?? data.mentionId],
      )
    ).rows[0];
    const presence = data.presence ?? current?.presence ?? "unknown";
    let met = data.met ?? current?.met ?? "unknown";
    if (data.met === "met" && presence !== "onsite")
      throw new AppError("INVALID_INPUT", "Une rencontre suppose une présence sur place : confirme d'abord la présence.");
    // La présence change et n'est plus « sur place » : la rencontre déduite d'avant ne tient plus.
    if (met === "met" && presence !== "onsite") met = "unknown";
    const invitation = data.invitation ?? current?.invitation ?? "none";
    if (current) {
      await client.query(`UPDATE calendar_participants SET invitation = $2, presence = $3, met = $4, source = $5 WHERE id = $1`, [
        current.id,
        invitation,
        presence,
        met,
        data.source,
      ]);
    } else {
      await client.query(
        `INSERT INTO calendar_participants (event_item_id, occurrence_start, person_item_id, mention_id, invitation, presence, met, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [data.eventId, start, data.personId ?? null, data.mentionId ?? null, invitation, presence, met, data.source],
      );
    }
    await emitEvent(client, { type: "calendar.participation_changed", actor, payload: { presence, met } });
    return { invitation, presence, met };
  });
}

export async function listParticipants(db: Queryable, eventId: string, occurrenceStart: Date): Promise<Participation[]> {
  const rows = await db.query<{
    person_item_id: string | null;
    mention_id: string | null;
    label: string;
    invitation: Participation["invitation"];
    presence: Participation["presence"];
    met: Participation["met"];
    source: string;
  }>(
    `SELECT c.person_item_id, c.mention_id, coalesce(i.title, m.label) AS label, c.invitation, c.presence, c.met, c.source
       FROM calendar_participants c LEFT JOIN items i ON i.id = c.person_item_id LEFT JOIN crm_mentions m ON m.id = c.mention_id
      WHERE c.event_item_id = $1 AND c.occurrence_start = $2 ORDER BY lower(coalesce(i.title, m.label))`,
    [eventId, occurrenceStart],
  );
  return rows.rows.map((r) => ({
    personId: r.person_item_id,
    mentionId: r.mention_id,
    label: r.label,
    invitation: r.invitation,
    presence: r.presence,
    met: r.met,
    source: r.source,
  }));
}

/** Dernière rencontre physique CONFIRMÉE avec une personne (jamais déduite d'une invitation). */
export async function lastConfirmedEncounter(
  db: Queryable,
  personId: string,
  now = new Date(),
): Promise<{ eventId: string; at: Date; location: string | null } | null> {
  const row = (
    await db.query<{ event_item_id: string; occurrence_start: Date; location: string | null }>(
      `SELECT c.event_item_id, c.occurrence_start, e.location FROM calendar_participants c
         JOIN calendar_events e ON e.item_id = c.event_item_id
        WHERE c.person_item_id = $1 AND c.met = 'met' AND c.occurrence_start <= $2
        ORDER BY c.occurrence_start DESC LIMIT 1`,
      [personId, now],
    )
  ).rows[0];
  return row ? { eventId: row.event_item_id, at: row.occurrence_start, location: row.location } : null;
}

// ── La section Participants d'une occurrence (Communication V7, étape 06) ─────────────────────────

/** Au-delà, la coprésence ne vaut jamais rencontre : « croisé » se confirme personne par personne. */
export const LARGE_EVENT = 12;
const VIDEO_CALL = /(meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|whereby\.com|webex\.com|facetime\.apple\.com)/i;

/** Un lien de visioconférence dans le lieu ou les notes : la présence y est « à distance » par défaut. */
export function isVideoCall(location: string | null, notes: string | null): boolean {
  return VIDEO_CALL.test(`${location ?? ""} ${notes ?? ""}`);
}

export type ParticipantRow = Participation & {
  /** Consignée dans SYLAS ; sinon proposée par le calendrier (invitée) ou par un lien de l'élément. */
  stored: boolean;
  origin: "stored" | "calendar" | "linked";
  /** À confirmer après l'événement : un indice, jamais une preuve. */
  probable: boolean;
};

export type OccurrenceParticipants = {
  eventId: string;
  occurrenceStart: Date;
  occurrenceEnd: Date;
  /** L'occurrence est terminée : le relevé de présence a un sens. */
  past: boolean;
  cancelled: boolean;
  video: boolean;
  large: boolean;
  rows: ParticipantRow[];
  /** Adresses invitées qui ne sont dans aucune fiche du carnet (rien n'est créé pour elles). */
  outside: string[];
};

/**
 * L'occurrence à montrer : celle demandée si elle existe ; sinon, pour une série, la dernière commencée (c'est
 * celle dont on relève la présence), à défaut la prochaine.
 */
export async function participationOccurrence(
  db: Queryable,
  eventId: string,
  asked: Date | null,
  now = new Date(),
): Promise<{ start: Date; end: Date } | null> {
  const rows = (
    await db.query<{ start: Date; end: Date }>(
      `SELECT starts_at AS start, ends_at AS "end" FROM calendar_events WHERE item_id = $1
        UNION SELECT starts_at, ends_at FROM calendar_occurrences WHERE event_item_id = $1`,
      [eventId],
    )
  ).rows.sort((a, b) => a.start.getTime() - b.start.getTime());
  if (!rows.length) return null;
  if (asked) {
    const match = rows.find((r) => r.start.getTime() === asked.getTime());
    if (match) return match;
  }
  const started = rows.filter((r) => r.start.getTime() <= now.getTime());
  return started.at(-1) ?? rows[0]!;
}

/** Les dernières occurrences commencées d'une série : celles dont on relève la présence. */
export async function startedOccurrences(db: Queryable, eventId: string, limit = 6, now = new Date()): Promise<Date[]> {
  return (
    await db.query<{ start: Date }>(
      `SELECT starts_at AS start FROM calendar_occurrences WHERE event_item_id = $1 AND starts_at <= $2 ORDER BY starts_at DESC LIMIT $3`,
      [eventId, now, limit],
    )
  ).rows.map((r) => r.start);
}

const REPLY_RANK: Record<AttendeeReply, number> = { accepted: 0, tentative: 1, invited: 2, no_reply: 3, declined: 4 };

/**
 * Les participants d'une occurrence : ceux consignés, puis les invités du calendrier et les personnes reliées,
 * proposés sans rien écrire. Une invitation acceptée ne fait qu'un indice « à confirmer », jamais une présence.
 */
export async function occurrenceParticipants(
  db: Queryable,
  eventId: string,
  occurrence: { start: Date; end: Date },
  now = new Date(),
): Promise<OccurrenceParticipants | null> {
  const event = (
    await db.query<{ ics: string; status: string; location: string | null; notes: string | null }>(
      `SELECT e.ics, e.status, e.location, i.summary AS notes FROM calendar_events e JOIN items i ON i.id = e.item_id WHERE e.item_id = $1`,
      [eventId],
    )
  ).rows[0];
  if (!event) return null;
  let attendees: { email: string; reply: AttendeeReply }[] = [];
  try {
    attendees = eventAttendees(event.ics);
  } catch {
    attendees = [];
  }
  const stored = await listParticipants(db, eventId, occurrence.start);
  const emails = attendees.map((a) => a.email);
  const people = (
    await db.query<{ id: string; title: string; email: string | null; linked: boolean }>(
      `SELECT i.id, i.title, lower(e.email) AS email, false AS linked
         FROM crm_emails e JOIN items i ON i.id = e.person_item_id
        WHERE lower(e.email) = ANY($2::text[]) AND i.archived_at IS NULL
       UNION ALL
       SELECT i.id, i.title, NULL, true FROM items i
        WHERE i.kind = 'person' AND i.archived_at IS NULL
          AND EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = $1 AND l.to_item_id = i.id) OR (l.to_item_id = $1 AND l.from_item_id = i.id))`,
      [eventId, emails],
    )
  ).rows;
  const past = occurrence.end.getTime() <= now.getTime();
  const cancelled = event.status === "cancelled";
  const rows: ParticipantRow[] = stored.map((p) => ({ ...p, stored: true, origin: "stored" as const, probable: false }));
  const matched = new Set<string>();
  for (const person of people) {
    if (person.email) matched.add(person.email);
    const reply = person.email ? attendees.find((a) => a.email === person.email)!.reply : null;
    const existing = rows.find((r) => r.personId === person.id);
    if (existing) {
      // Consignée à la main sans réponse : on montre celle du calendrier, sans l'écrire.
      if (existing.stored && existing.invitation === "none" && reply) existing.invitation = reply;
      continue;
    }
    rows.push({
      personId: person.id,
      mentionId: null,
      label: person.title,
      invitation: reply ?? "none",
      presence: "unknown",
      met: "unknown",
      source: person.email ? "calendar" : "manual",
      stored: false,
      origin: person.email ? "calendar" : "linked",
      probable: false,
    });
  }
  for (const row of rows)
    row.probable = past && !cancelled && row.invitation !== "declined" && (row.presence === "unknown" || row.presence === "suggested");
  rows.sort(
    (a, b) =>
      Number(b.stored) - Number(a.stored) ||
      REPLY_RANK[(a.invitation === "none" ? "invited" : a.invitation) as AttendeeReply] -
        REPLY_RANK[(b.invitation === "none" ? "invited" : b.invitation) as AttendeeReply] ||
      a.label.localeCompare(b.label, "fr"),
  );
  return {
    eventId,
    occurrenceStart: occurrence.start,
    occurrenceEnd: occurrence.end,
    past,
    cancelled,
    video: isVideoCall(event.location, event.notes),
    large: rows.length + emails.filter((e) => !matched.has(e)).length > LARGE_EVENT,
    rows,
    outside: emails.filter((e) => !matched.has(e)),
  };
}

export const confirmParticipantsInput = z.strictObject({
  eventId: z.uuid(),
  occurrenceStart: z.iso.datetime({ offset: true }),
  personIds: z.array(z.uuid()).min(1).max(200),
  presence: z.enum(["onsite", "remote", "absent"]),
  /** « Je les ai croisés » : seulement pour une présence sur place, et jamais pour un grand événement. */
  met: z.boolean().default(false),
});

/**
 * Le relevé en lot après l'événement : la même présence pour les personnes cochées (les exceptions restent
 * décochées). Une invitation n'est jamais touchée ; rien ne part chez le fournisseur du calendrier.
 */
export async function confirmParticipants(db: Queryable, input: z.input<typeof confirmParticipantsInput>, actor: Actor) {
  const data = confirmParticipantsInput.parse(input);
  return withTransaction(db, async (client) => {
    if (data.met) {
      if (data.presence !== "onsite")
        throw new AppError("INVALID_INPUT", "Une rencontre suppose une présence sur place : confirme d'abord la présence.");
      const view = await occurrenceParticipants(client, data.eventId, await occurrenceOf(client, data.eventId, data.occurrenceStart));
      if (view?.large)
        throw new AppError(
          "INVALID_INPUT",
          "Grand événement : être présents au même endroit ne veut pas dire s'être croisés. Confirme les rencontres une par une.",
        );
    }
    for (const personId of new Set(data.personIds))
      await setParticipation(
        client,
        {
          eventId: data.eventId,
          occurrenceStart: data.occurrenceStart,
          personId,
          presence: data.presence,
          ...(data.met ? { met: "met" as const } : {}),
        },
        actor,
      );
    return { confirmed: new Set(data.personIds).size };
  });
}

async function occurrenceOf(db: Queryable, eventId: string, startIso: string) {
  const found = await participationOccurrence(db, eventId, new Date(startIso));
  if (!found || found.start.getTime() !== new Date(startIso).getTime())
    throw new AppError("NOT_FOUND", "Cette occurrence de l'événement est introuvable.");
  return found;
}
