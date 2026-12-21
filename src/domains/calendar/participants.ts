import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";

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
    const occurrence = await client.query(
      `SELECT 1 FROM calendar_events e WHERE e.item_id = $1 AND (e.starts_at = $2
          OR EXISTS (SELECT 1 FROM calendar_occurrences o WHERE o.event_item_id = e.item_id AND o.starts_at = $2))`,
      [data.eventId, start],
    );
    if (!occurrence.rowCount) throw new AppError("NOT_FOUND", "Cette occurrence de l'événement est introuvable.");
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
