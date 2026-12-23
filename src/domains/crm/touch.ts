import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import type { Level } from "./network-proximity";
import {
  baseline,
  latest,
  suggestCadence,
  touchDue,
  type Contacts,
  type ResetOn,
  type Touch,
  type TouchState,
  type TouchSuggestion,
} from "./touch-rules";

/** Relations à entretenir (Communication V7, étape 10C) : lecture. Les règles et leur raison sont dans `touch-rules.ts`. */
const CONTACTS = `
  SELECT p.item_id, i.title, i.context_id, p.keep_in_touch_days, p.last_interaction_at, i.created_at,
         r.reset_on, r.reason, r.activated_on::text, r.snoozed_until::text, r.paused_on::text, r.dismissed_at,
         greatest(
           (SELECT max(x.occurred_at) FROM crm_interactions x WHERE x.person_item_id = p.item_id AND x.occurred_at <= $1
               AND x.kind IN ('mail_received', 'mail_sent', 'call', 'message')),
           (SELECT max(m.sent_at) FROM message_entries m JOIN message_threads t ON t.id = m.thread_id
             WHERE t.person_id = p.item_id AND t.kind = 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL AND m.deleted_at IS NULL),
           (SELECT max(c.occurrence_start) FROM calendar_participants c
             WHERE c.person_item_id = p.item_id AND c.presence = 'remote' AND c.occurrence_start <= $1)) AS last_exchange,
         greatest(
           (SELECT max(e.occurred_at) FROM crm_encounters e JOIN crm_encounter_people ep ON ep.encounter_id = e.id
             WHERE ep.person_id = p.item_id AND e.occurred_at <= $1),
           (SELECT max(c.occurrence_start) FROM calendar_participants c
             WHERE c.person_item_id = p.item_id AND c.met = 'met' AND c.occurrence_start <= $1)) AS last_encounter
    FROM crm_people p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
    LEFT JOIN crm_person_reminders r ON r.person_id = p.item_id`;

type Row = {
  item_id: string;
  title: string;
  context_id: string | null;
  keep_in_touch_days: number | null;
  last_interaction_at: Date | null;
  created_at: Date;
  reset_on: ResetOn | null;
  reason: string | null;
  activated_on: string | null;
  snoozed_until: string | null;
  paused_on: string | null;
  dismissed_at: Date | null;
  last_exchange: Date | null;
  last_encounter: Date | null;
};

const contactsOf = (r: Row): Contacts => ({
  lastExchange: r.last_exchange,
  lastEncounter: r.last_encounter,
  lastAny: latest(r.last_exchange, r.last_encounter, r.last_interaction_at),
});

/** Les mails suivis qui attendent encore une réponse, par personne. */
async function awaiting(db: Queryable, ids: string[]): Promise<Map<string, { followupId: string; subject: string }>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ person_id: string; id: string; subject: string | null }>(
    `SELECT DISTINCT ON (e.person_item_id) e.person_item_id AS person_id, f.id, m.subject
       FROM mail_followups f
       JOIN mail_followup_recipients fr ON fr.followup_id = f.id AND fr.state <> 'replied'
       JOIN crm_emails e ON e.email = lower(fr.address) AND e.person_item_id = ANY($1::uuid[])
       JOIN mail_messages m ON m.item_id = f.mail_item_id
       JOIN tasks t ON t.item_id = f.task_item_id AND t.status NOT IN ('done', 'cancelled')
       JOIN items ti ON ti.id = f.task_item_id AND ti.archived_at IS NULL
      WHERE f.status <> 'closed'
      ORDER BY e.person_item_id, f.sent_at DESC`,
    [ids],
  );
  return new Map(rows.rows.map((r) => [r.person_id, { followupId: r.id, subject: r.subject || "(sans objet)" }]));
}

/** Les personnes que Alex suit (un rythme choisi), la plus en retard d'abord. */
export async function listTouches(db: Queryable, options: { personId?: string; today?: string; now?: Date } = {}): Promise<Touch[]> {
  const now = options.now ?? new Date();
  const today = options.today ?? localDate(now);
  const rows = (
    await db.query<Row>(`${CONTACTS} WHERE p.keep_in_touch_days IS NOT NULL AND ($2::uuid IS NULL OR p.item_id = $2)`, [
      now,
      options.personId ?? null,
    ])
  ).rows;
  const waiting = await awaiting(
    db,
    rows.map((r) => r.item_id),
  );
  return rows
    .map((r): Touch => {
      const resetOn = r.reset_on ?? "any";
      const contacts = contactsOf(r);
      const last = baseline(resetOn, contacts);
      const dueOn = touchDue({
        days: r.keep_in_touch_days!,
        last: last ? localDate(last) : null,
        since: r.activated_on ?? localDate(r.created_at),
        snoozedUntil: r.snoozed_until,
        pausedOn: r.paused_on,
      });
      const state: TouchState = !dueOn ? "paused" : dueOn <= today ? "due" : r.snoozed_until === dueOn ? "snoozed" : "waiting";
      return {
        personId: r.item_id,
        name: r.title,
        contextId: r.context_id,
        days: r.keep_in_touch_days!,
        resetOn,
        reason: r.reason,
        lastExchange: contacts.lastExchange,
        lastEncounter: contacts.lastEncounter,
        dueOn,
        snoozedUntil: r.snoozed_until,
        state,
        awaitingReply: waiting.get(r.item_id) ?? null,
      };
    })
    .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || a.name.localeCompare(b.name, "fr"));
}

/** L'échéance de chaque personne suivie : la même partout (annuaire, listes, rappels). */
export async function touchDueDates(db: Queryable, now = new Date()): Promise<Map<string, string | null>> {
  return new Map((await listTouches(db, { now })).map((t) => [t.personId, t.dueOn]));
}

/**
 * Des rythmes PROPOSÉS, jamais actifs : les personnes proches, favorites ou importantes sans rythme. Une proposition
 * écartée ne revient pas. `personId` : la proposition de sa fiche, quelle que soit sa place.
 */
export async function suggestTouches(
  db: Queryable,
  options: { personId?: string; limit?: number; now?: Date } = {},
): Promise<TouchSuggestion[]> {
  const now = options.now ?? new Date();
  const rows = (
    await db.query<Row & { level: Level | null; days: string[] | null }>(
      `WITH base AS (${CONTACTS} WHERE p.keep_in_touch_days IS NULL AND ($2::uuid IS NULL OR p.item_id = $2))
       SELECT base.*, coalesce(n.manual_level, n.suggested_level) AS level,
              (SELECT array_agg(DISTINCT d) FROM (
                 SELECT to_char(x.occurred_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS d FROM crm_interactions x
                  WHERE x.person_item_id = base.item_id AND x.kind IN ('mail_received', 'mail_sent', 'call', 'message')
                    AND x.occurred_at BETWEEN $1::timestamptz - interval '1 year' AND $1
                 UNION
                 SELECT to_char(m.sent_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') FROM message_entries m JOIN message_threads t ON t.id = m.thread_id
                  WHERE t.person_id = base.item_id AND t.kind = 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL
                    AND m.deleted_at IS NULL AND m.sent_at BETWEEN $1::timestamptz - interval '1 year' AND $1) q) AS days
         FROM base JOIN crm_people p ON p.item_id = base.item_id LEFT JOIN crm_network_people n ON n.person_id = base.item_id
        WHERE $2::uuid IS NOT NULL
           OR (base.dismissed_at IS NULL AND (coalesce(n.manual_level, n.suggested_level) <= 3 OR p.important OR p.favorite_at IS NOT NULL))
        ORDER BY coalesce(n.manual_level, n.suggested_level, 3), greatest(base.last_exchange, base.last_encounter) NULLS FIRST, base.title
        LIMIT $3`,
      [now, options.personId ?? null, options.limit ?? 12],
    )
  ).rows;
  return rows.map((r) => ({
    personId: r.item_id,
    name: r.title,
    ...suggestCadence({ level: r.level, exchangeDays: r.days ?? [] }),
    lastExchange: r.last_exchange,
    lastEncounter: r.last_encounter,
  }));
}
