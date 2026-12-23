import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { localDate } from "../../lib/time";
import { getCalendarEvent } from "../calendar/events";
import { occurrenceParticipants, participationOccurrence, type ParticipantRow } from "../calendar/participants";
import { personActivity, type ActivityFact } from "../crm/activity";
import { listFollowups } from "../mail/followups";
import { mailsNeedingAttention } from "../mail/attention";
import { threadsNeedingReply } from "../messages/attention";

/**
 * Préparer un rendez-vous (Communication V7, étape 10C, C12) : ce que SYLAS sait déjà, réuni pour UNE occurrence.
 *
 * Tout se recalcule à l'ouverture : aucune synthèse d'une relation n'est gardée. Seul l'objectif écrit par Alex est
 * enregistré, pour cette occurrence, sans toucher à l'événement ni prévenir les invités. Chaque échange cité mène à sa
 * source ; ce qui manque est dit. Papiers d'identité et de santé ne sont ni cités ni comptés.
 */
const MAX_PEOPLE = 12;
const EXCHANGES = 3;

export type PreparedPerson = {
  id: string | null;
  name: string;
  jobTitle: string | null;
  organization: { id: string | null; name: string } | null;
  invitation: ParticipantRow["invitation"];
  presence: ParticipantRow["presence"];
  origin: ParticipantRow["origin"];
  exchanges: (Pick<ActivityFact, "key" | "action" | "at" | "detail" | "href" | "source"> & { why: string })[];
  lastEncounter: Pick<ActivityFact, "at" | "approximate" | "place" | "detail" | "href" | "source"> | null;
};
export type Commitment = { key: string; side: "mine" | "theirs"; text: string; href: string; dueOn: string | null; who: string | null };
export type Preparation = {
  eventId: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  notes: string | null;
  contextId: string | null;
  cancelled: boolean;
  objective: string | null;
  people: PreparedPerson[];
  /** Au-delà de douze personnes, les autres sont nommées sans détail. */
  others: string[];
  tasks: { id: string; title: string; dueOn: string | null; about: string }[];
  commitments: Commitment[];
  documents: { id: string; title: string; about: string }[];
  missing: string[];
};

const STOP = new Set(["avec", "pour", "dans", "chez", "réunion", "reunion", "rendez", "point", "appel", "sans", "entre", "vous"]);
const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 3 && !STOP.has(w)),
  );

/** Les échanges utiles d'abord : même sujet que le rendez-vous, puis même projet, puis les plus récents. */
export function relevantExchanges(facts: ActivityFact[], event: { title: string; contextId: string | null }): PreparedPerson["exchanges"] {
  const topic = words(event.title);
  return facts
    .filter((f) => f.exchange || f.kind === "note")
    .map((f) => {
      const same = [...words(f.detail ?? "")].some((w) => topic.has(w));
      const project = event.contextId !== null && f.contextId === event.contextId;
      return { f, rank: same ? 0 : project ? 1 : 2, why: same ? "même sujet" : project ? "même projet" : "récent" };
    })
    .sort((a, b) => a.rank - b.rank || b.f.at.getTime() - a.f.at.getTime())
    .slice(0, EXCHANGES)
    .map(({ f, why }) => ({ key: f.key, action: f.action, at: f.at, detail: f.detail, href: f.href, source: f.source, why }));
}

export async function prepareMeeting(
  db: Queryable,
  keys: Keyring,
  eventId: string,
  asked: Date | null,
  now = new Date(),
): Promise<Preparation | null> {
  const event = await getCalendarEvent(db, eventId);
  if (!event) return null;
  // La prochaine occurrence d'abord : on prépare ce qui vient, pas la dernière séance passée.
  const next =
    asked ??
    (
      await db.query<{ s: Date | null }>(`SELECT min(starts_at) AS s FROM calendar_occurrences WHERE event_item_id = $1 AND ends_at > $2`, [
        eventId,
        now,
      ])
    ).rows[0]?.s ??
    null;
  const occurrence = await participationOccurrence(db, eventId, next, now);
  if (!occurrence) return null;
  const today = localDate(now);
  const [participants, objective, mailsOn, messagesOn, tasksOn, documentsOn] = await Promise.all([
    occurrenceParticipants(db, eventId, occurrence, now),
    db.query<{ objective: string }>(`SELECT objective FROM calendar_preparations WHERE event_item_id = $1 AND occurrence_start = $2`, [
      eventId,
      occurrence.start,
    ]),
    isModuleEnabled(db, "mails"),
    isModuleEnabled(db, "messages"),
    isModuleEnabled(db, "taches"),
    isModuleEnabled(db, "documents"),
  ]);
  const rows = (participants?.rows ?? []).filter((r) => r.invitation !== "declined" && r.presence !== "absent");
  const declined = (participants?.rows ?? []).filter((r) => !rows.includes(r));
  const detailed = rows.slice(0, MAX_PEOPLE);
  const ids = detailed.flatMap((r) => (r.personId ? [r.personId] : []));
  const cards = new Map(
    (
      await db.query<{ id: string; job_title: string | null; organization: string | null; org_id: string | null; emails: string[] }>(
        `SELECT p.item_id AS id, p.job_title, p.organization,
                (SELECT l.to_item_id FROM item_links l WHERE l.from_item_id = p.item_id AND l.relation = 'member_of' ORDER BY l.created_at LIMIT 1) AS org_id,
                coalesce((SELECT array_agg(e.email) FROM crm_emails e WHERE e.person_item_id = p.item_id), '{}') AS emails
           FROM crm_people p WHERE p.item_id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows.map((r) => [r.id, r]),
  );

  const people: PreparedPerson[] = [];
  for (const r of [...detailed, ...declined.slice(0, MAX_PEOPLE)]) {
    const card = r.personId ? cards.get(r.personId) : undefined;
    const activity = card ? await personActivity(db, r.personId!, now) : null;
    people.push({
      id: r.personId,
      name: r.label,
      jobTitle: card?.job_title ?? null,
      organization: card?.organization ? { id: card.org_id, name: card.organization } : null,
      invitation: r.invitation,
      presence: r.presence,
      origin: r.origin,
      exchanges: activity ? relevantExchanges(activity.facts, event) : [],
      lastEncounter: activity?.lastEncounter ?? null,
    });
  }

  const links = (
    await db.query<{ id: string; kind: string; title: string; about: string; due_on: string | null; open: boolean; hidden: boolean }>(
      `SELECT DISTINCT ON (i.id) i.id, i.kind, i.title, CASE WHEN o.id = $1 THEN 'ce rendez-vous' ELSE o.title END AS about, t.due_on::text,
              coalesce(t.status NOT IN ('done', 'cancelled'), true) AS open,
              (d.item_id IS NOT NULL AND (d.category IN ('identite', 'sante') OR d.title_enc IS NOT NULL)) AS hidden
         FROM item_links l
         JOIN items o ON o.id = CASE WHEN l.from_item_id = ANY($2::uuid[]) THEN l.from_item_id ELSE l.to_item_id END
         JOIN items i ON i.id = CASE WHEN l.from_item_id = ANY($2::uuid[]) THEN l.to_item_id ELSE l.from_item_id END
         LEFT JOIN tasks t ON t.item_id = i.id LEFT JOIN documents d ON d.item_id = i.id
        WHERE (l.from_item_id = ANY($2::uuid[]) OR l.to_item_id = ANY($2::uuid[])) AND i.kind IN ('task', 'document') AND i.archived_at IS NULL
        ORDER BY i.id, (o.id = $1) DESC`,
      [eventId, [eventId, ...ids]],
    )
  ).rows;

  const commitments: Commitment[] = [];
  const byEmail = new Map([...cards.values()].flatMap((c) => c.emails.map((e) => [e, c.id] as const)));
  const nameOf = new Map(detailed.map((r) => [r.personId, r.label]));
  const followedTasks = new Set<string>();
  if (mailsOn && ids.length) {
    for (const f of await listFollowups(db, { today, limit: 300 })) {
      const who = f.recipients.find((x) => x.state !== "replied" && byEmail.has(x.address));
      if (!who) continue;
      followedTasks.add(f.taskId);
      commitments.push({
        key: `suivi/${f.id}`,
        side: "theirs",
        text: f.remaining ? `Il manque : ${f.remaining}` : `Réponse attendue : ${f.subject || "(sans objet)"}`,
        href: `/mails/${f.mailId}`,
        dueOn: f.dueOn,
        who: nameOf.get(byEmail.get(who.address)!) ?? null,
      });
    }
    for (const m of await mailsNeedingAttention(db, today, 300)) {
      const id = m.fromAddress ? byEmail.get(m.fromAddress.toLowerCase()) : undefined;
      if (id && (m.reasons.includes("reply") || m.reasons.includes("action")))
        commitments.push({
          key: `mail/${m.id}`,
          side: "mine",
          text: `${m.reasons.includes("reply") ? "Attend ta réponse" : "Te demande une action"} : ${m.title}`,
          href: `/mails/${m.id}`,
          dueOn: m.dueOn,
          who: nameOf.get(id) ?? null,
        });
    }
  }
  if (messagesOn && ids.length) {
    const owners = new Map(
      (
        await db.query<{ id: string; person_id: string }>(`SELECT id, person_id FROM message_threads WHERE person_id = ANY($1::uuid[])`, [
          ids,
        ])
      ).rows.map((r) => [r.id, r.person_id]),
    );
    if (owners.size)
      for (const t of await threadsNeedingReply(db, keys, now)) {
        const id = owners.get(t.id);
        if (id)
          commitments.push({
            key: `fil/${t.id}`,
            side: "mine",
            text: `Attend ta réponse sur ${t.platform}`,
            href: `/messages?fil=${t.id}`,
            dueOn: t.due,
            who: nameOf.get(id) ?? null,
          });
      }
  }

  const missing: string[] = [];
  if (!rows.length) missing.push("Personne n'est invité ni relié : ajoute les participants dans l'événement.");
  if (participants?.outside.length)
    missing.push(
      `${participants.outside.length} invité${participants.outside.length > 1 ? "s" : ""} sans fiche : ${participants.outside.slice(0, 5).join(", ")}${participants.outside.length > 5 ? "…" : ""}`,
    );
  if (detailed.some((r) => !r.personId))
    missing.push("Une personne est connue par son nom seulement : ses échanges ne peuvent pas être retrouvés.");
  if (!mailsOn) missing.push("Mails éteints : les échanges par mail récents peuvent manquer.");
  if (!messagesOn) missing.push("Messages éteints : les conversations ne sont pas lues.");
  if (!tasksOn) missing.push("Tâches éteintes.");
  if (!documentsOn) missing.push("Documents éteints.");
  if (mailsOn) {
    const stale = (
      await db.query<{ label: string }>(
        `SELECT label FROM connectors WHERE kind IN ('gmail', 'outlook-graph') AND enabled AND (last_success_at IS NULL OR last_success_at < $1::timestamptz - interval '1 day')`,
        [now],
      )
    ).rows;
    if (stale.length) missing.push(`Relève en retard : ${stale.map((c) => c.label).join(", ")}.`);
  }

  return {
    eventId,
    title: event.title,
    start: occurrence.start,
    end: occurrence.end,
    allDay: event.allDay,
    location: event.location,
    notes: event.notes,
    contextId: event.contextId,
    cancelled: event.status === "cancelled",
    objective: objective.rows[0]?.objective ?? null,
    people,
    others: rows.slice(MAX_PEOPLE).map((r) => r.label),
    tasks: tasksOn
      ? links
          .filter((l) => l.kind === "task" && l.open && !followedTasks.has(l.id))
          .map((l) => ({ id: l.id, title: l.title, dueOn: l.due_on, about: l.about }))
          .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || a.title.localeCompare(b.title, "fr"))
      : [],
    commitments: commitments.sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999")),
    documents: documentsOn
      ? links.filter((l) => l.kind === "document" && !l.hidden).map((l) => ({ id: l.id, title: l.title, about: l.about }))
      : [],
    missing,
  };
}

export const objectiveInput = z.strictObject({
  eventId: z.uuid(),
  occurrenceStart: z.iso.datetime({ offset: true }),
  objective: z.string().trim().max(1000),
});

/** L'objectif d'Alex pour cette occurrence ; vide, il s'efface. L'événement et son calendrier ne changent pas. */
export async function setObjective(db: Queryable, input: z.input<typeof objectiveInput>, actor: Actor) {
  const data = objectiveInput.parse(input);
  const start = new Date(data.occurrenceStart);
  return withTransaction(db, async (client) => {
    const known = await client.query(
      `SELECT 1 FROM calendar_events e JOIN items i ON i.id = e.item_id AND i.archived_at IS NULL
        WHERE e.item_id = $1 AND (e.starts_at = $2 OR EXISTS (SELECT 1 FROM calendar_occurrences o WHERE o.event_item_id = $1 AND o.starts_at = $2))`,
      [data.eventId, start],
    );
    if (!known.rowCount) throw new AppError("NOT_FOUND", "Ce rendez-vous est introuvable.");
    if (data.objective)
      await client.query(
        `INSERT INTO calendar_preparations (event_item_id, occurrence_start, objective) VALUES ($1, $2, $3)
         ON CONFLICT (event_item_id, occurrence_start) DO UPDATE SET objective = EXCLUDED.objective, updated_at = now()`,
        [data.eventId, start, data.objective],
      );
    else await client.query(`DELETE FROM calendar_preparations WHERE event_item_id = $1 AND occurrence_start = $2`, [data.eventId, start]);
    await emitEvent(client, { type: "calendar.meeting_prepared", actor, payload: { objective: data.objective ? "set" : "cleared" } });
    return { objective: data.objective || null };
  });
}
