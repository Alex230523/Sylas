import { z } from "zod";
import type { Queryable } from "../../lib/db";

/**
 * L'activité d'une personne (Communication V7, C6) : une chronologie de faits, chacun avec son action, sa date
 * (celle du fait, distincte de la date de saisie), un motif factuel, son contexte et l'accès à sa source.
 *
 * Ce qui est un ÉCHANGE (mails, messages directs, appels, présence à distance) est séparé de ce qui est une
 * RENCONTRE physique (« Je l'ai croisé », présence sur place confirmée) : une invitation, un rendez-vous prévu ou un
 * changement de fiche (un numéro modifié) n'en sont jamais. Les doublons autour d'un même événement sont regroupés.
 * Un fait dont la source a disparu reste, sans lien. Rien n'est lu dans le contenu des messages : on compte.
 */
export type ActivityKind = "mail" | "message" | "call" | "meeting" | "encounter" | "note" | "change" | "task" | "document";

export const ACTIVITY_TYPES = {
  echanges: { label: "Échanges", kinds: ["mail", "message", "call"] },
  rencontres: { label: "Rencontres", kinds: ["encounter"] },
  "rendez-vous": { label: "Rendez-vous", kinds: ["meeting"] },
  notes: { label: "Notes", kinds: ["note"] },
  fiche: { label: "Fiche", kinds: ["change"] },
  liens: { label: "Tâches et documents", kinds: ["task", "document"] },
} as const satisfies Record<string, { label: string; kinds: ActivityKind[] }>;
export type ActivityType = keyof typeof ACTIVITY_TYPES;
export const ACTIVITY_PERIODS = { "30j": 30, "6m": 182, "1a": 365, tout: null } as const;
export type ActivityPeriod = keyof typeof ACTIVITY_PERIODS;

export type ActivityFact = {
  /** Clé de source stable : départage deux faits à la même date, toujours dans le même ordre. */
  key: string;
  kind: ActivityKind;
  action: string;
  at: Date;
  /** Date de saisie, quand elle diffère du fait (une rencontre notée le lendemain). */
  recordedAt: Date | null;
  approximate: boolean;
  detail: string | null;
  place: string | null;
  contextId: string | null;
  href: string | null;
  source: string;
  exchange: boolean;
  encounter: boolean;
  encounterId: string | null;
};

export type PersonActivity = {
  facts: ActivityFact[];
  upcoming: ActivityFact[];
  lastExchange: ActivityFact | null;
  lastEncounter: ActivityFact | null;
};

const MAIL_ACTIONS = { mail_received: "Mail reçu", mail_sent: "Mail envoyé" } as const;
const FIELD_LABELS: Record<string, string> = {
  givenName: "prénom",
  familyName: "nom",
  title: "nom",
  jobTitle: "fonction",
  organization: "organisation",
  emails: "adresses mail",
  phones: "téléphones",
  birthday: "anniversaire",
  notes: "note",
  tags: "étiquettes",
  linkedin: "LinkedIn",
  relationships: "relations",
  context: "projet",
  keepInTouchDays: "rythme de contact",
  giftIdeas: "idées cadeaux",
  important: "importance",
  languages: "langues",
  addresses: "adresse postale",
};
const sourceHref = (kind: string, id: string) =>
  kind === "mail" ? `/mails/${id}` : kind === "event" ? `/agenda/evenements/${id}` : kind === "task" ? `/taches/${id}` : `/elements/${id}`;
const enteredLater = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) >= 60_000;

export async function personActivity(db: Queryable, personId: string, now = new Date()): Promise<PersonActivity> {
  if (!z.uuid().safeParse(personId).success) return { facts: [], upcoming: [], lastExchange: null, lastEncounter: null };
  const [interactions, messages, encounters, participations, changes, links] = await Promise.all([
    db.query<{
      id: string;
      occurred_at: Date;
      created_at: Date;
      kind: string;
      note: string | null;
      source_id: string | null;
      source_kind: string | null;
      source_title: string | null;
      source_archived: boolean;
      context_id: string | null;
      missing: boolean;
    }>(
      `SELECT x.id::text, x.occurred_at, x.created_at, x.kind, x.note, s.id AS source_id, s.kind AS source_kind, s.title AS source_title,
              s.archived_at IS NOT NULL AS source_archived, s.context_id, (x.source_item_id IS NOT NULL AND s.id IS NULL) AS missing
         FROM crm_interactions x LEFT JOIN items s ON s.id = x.source_item_id
        WHERE x.person_item_id = $1 ORDER BY x.occurred_at DESC LIMIT 500`,
      [personId],
    ),
    // Messages directs : un fait par fil et par jour, compté sans rien déchiffrer ; fils privés et exclus écartés.
    db.query<{
      thread_id: string;
      platform: string;
      day: string;
      incoming: number;
      outgoing: number;
      last_at: Date;
      context_id: string | null;
    }>(
      `SELECT t.id AS thread_id, a.platform, to_char(m.sent_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day,
              count(*) FILTER (WHERE m.direction = 'in')::int AS incoming, count(*) FILTER (WHERE m.direction = 'out')::int AS outgoing,
              max(m.sent_at) AS last_at, t.context_id
         FROM message_entries m JOIN message_threads t ON t.id = m.thread_id JOIN message_accounts a ON a.id = t.account_id
        WHERE t.person_id = $1 AND t.kind = 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL AND m.deleted_at IS NULL
        GROUP BY t.id, a.platform, day, t.context_id ORDER BY max(m.sent_at) DESC LIMIT 300`,
      [personId],
    ),
    db.query<{
      id: string;
      occurred_at: Date;
      created_at: Date;
      approximate: boolean;
      place: string | null;
      event_item_id: string | null;
      event_title: string | null;
      occurrence_start: Date | null;
      context_id: string | null;
      reason: string | null;
      others: number;
    }>(
      `SELECT x.id, x.occurred_at, x.created_at, x.approximate, x.place, x.event_item_id, ev.title AS event_title, x.occurrence_start,
              x.context_id, x.reason, (SELECT count(*)::int - 1 FROM crm_encounter_people o WHERE o.encounter_id = x.id) AS others
         FROM crm_encounters x JOIN crm_encounter_people p ON p.encounter_id = x.id AND p.person_id = $1
         LEFT JOIN items ev ON ev.id = x.event_item_id
        ORDER BY x.occurred_at DESC LIMIT 300`,
      [personId],
    ),
    db.query<{
      event_item_id: string;
      occurrence_start: Date;
      presence: string;
      met: string;
      title: string;
      location: string | null;
      context_id: string | null;
      updated_at: Date;
    }>(
      `SELECT c.event_item_id, c.occurrence_start, c.presence, c.met, i.title, e.location, i.context_id, c.updated_at
         FROM calendar_participants c JOIN calendar_events e ON e.item_id = c.event_item_id JOIN items i ON i.id = e.item_id
        WHERE c.person_item_id = $1 AND (c.met = 'met' OR c.presence = 'remote')`,
      [personId],
    ),
    db.query<{ id: string; type: string; occurred_at: Date; actor: string; payload: { fields?: string[] } }>(
      `SELECT id::text, type, occurred_at, actor, payload FROM events
        WHERE item_id = $1 AND type IN ('item.created', 'item.updated') ORDER BY id DESC LIMIT 100`,
      [personId],
    ),
    db.query<{ id: string; kind: string; title: string; created_at: Date; archived: boolean; context_id: string | null }>(
      `SELECT i.id, i.kind, i.title, l.created_at, i.archived_at IS NOT NULL AS archived, i.context_id
         FROM item_links l JOIN items i ON i.id = CASE WHEN l.from_item_id = $1 THEN l.to_item_id ELSE l.from_item_id END
        WHERE (l.from_item_id = $1 OR l.to_item_id = $1) AND i.kind IN ('task', 'document')`,
      [personId],
    ),
  ]);

  const facts: ActivityFact[] = [];
  const upcoming: ActivityFact[] = [];
  // Un événement est raconté une fois : la rencontre notée l'emporte sur la présence, qui l'emporte sur le rendez-vous.
  const coveredEvents = new Set<string>();
  const eventKey = (id: string, start: Date | null) => `${id}@${start?.toISOString() ?? ""}`;

  for (const e of encounters.rows) {
    if (e.event_item_id) coveredEvents.add(e.event_item_id);
    if (e.event_item_id && e.occurrence_start) coveredEvents.add(eventKey(e.event_item_id, e.occurrence_start));
    facts.push({
      key: `encounter/${e.id}`,
      kind: "encounter",
      action: e.others > 0 ? `Rencontre (avec ${e.others} autre${e.others > 1 ? "s" : ""})` : "Rencontre",
      at: e.occurred_at,
      recordedAt: enteredLater(e.created_at, e.occurred_at) ? e.created_at : null,
      approximate: e.approximate,
      detail: e.reason ?? e.event_title,
      place: e.place,
      contextId: e.context_id,
      href: e.event_item_id ? `/agenda/evenements/${e.event_item_id}` : null,
      source: e.event_item_id ? "Noté depuis l'agenda" : "Noté à la main",
      exchange: false,
      encounter: true,
      encounterId: e.id,
    });
  }
  for (const p of participations.rows) {
    const key = eventKey(p.event_item_id, p.occurrence_start);
    if (coveredEvents.has(key)) continue;
    coveredEvents.add(key);
    coveredEvents.add(p.event_item_id);
    const met = p.met === "met";
    facts.push({
      key: `participation/${key}`,
      kind: met ? "encounter" : "call",
      action: met ? "Rencontre" : "Présence à distance",
      at: p.occurrence_start,
      recordedAt: enteredLater(p.updated_at, p.occurrence_start) ? p.updated_at : null,
      approximate: false,
      detail: p.title,
      place: met ? p.location : null,
      contextId: p.context_id,
      href: `/agenda/evenements/${p.event_item_id}`,
      source: "Agenda",
      exchange: !met,
      encounter: met,
      encounterId: null,
    });
  }
  for (const x of interactions.rows) {
    const kind: ActivityKind =
      x.kind === "mail_received" || x.kind === "mail_sent" ? "mail" : x.kind === "meeting" ? "meeting" : (x.kind as ActivityKind);
    if (kind === "meeting" && x.source_id && coveredEvents.has(x.source_id)) continue;
    const fact: ActivityFact = {
      key: `interaction/${x.id}`,
      kind,
      action:
        x.kind in MAIL_ACTIONS
          ? MAIL_ACTIONS[x.kind as keyof typeof MAIL_ACTIONS]
          : x.kind === "meeting"
            ? x.source_id
              ? "Rendez-vous (invitée)"
              : "Rendez-vous noté"
            : x.kind === "call"
              ? "Appel noté"
              : x.kind === "message"
                ? "Message noté"
                : "Note",
      at: x.occurred_at,
      recordedAt: !x.source_id && enteredLater(x.created_at, x.occurred_at) ? x.created_at : null,
      approximate: false,
      detail: x.source_title ?? x.note,
      place: null,
      contextId: x.context_id,
      // Une source archivée ou supprimée : le fait reste, sans lien.
      href: x.source_id && !x.source_archived ? sourceHref(x.source_kind!, x.source_id) : null,
      source: x.missing
        ? "Source supprimée"
        : x.source_archived
          ? "Source archivée"
          : x.source_id
            ? kind === "mail"
              ? "Mails"
              : "Agenda"
            : "Noté à la main",
      // Un rendez-vous prévu n'est pas un échange ; un appel ou un message noté à la main, si.
      exchange: kind === "mail" || kind === "call" || kind === "message",
      encounter: false,
      encounterId: null,
    };
    if (kind === "meeting" && x.occurred_at.getTime() > now.getTime()) upcoming.push(fact);
    else facts.push(fact);
  }
  for (const m of messages.rows) {
    const total = m.incoming + m.outgoing;
    facts.push({
      key: `messages/${m.thread_id}/${m.day}`,
      kind: "message",
      action: `${total} message${total > 1 ? "s" : ""} échangé${total > 1 ? "s" : ""}`,
      at: m.last_at,
      recordedAt: null,
      approximate: false,
      detail: `${m.incoming} reçu${m.incoming > 1 ? "s" : ""}, ${m.outgoing} envoyé${m.outgoing > 1 ? "s" : ""}`,
      place: null,
      contextId: m.context_id,
      href: `/messages?contact=${personId}`,
      source: m.platform,
      exchange: true,
      encounter: false,
      encounterId: null,
    });
  }
  for (const c of changes.rows) {
    const fields = (c.payload.fields ?? []).filter((f) => f !== "interactions");
    if (c.type === "item.updated" && !fields.length) continue;
    const professional = fields.some((f) => f === "jobTitle" || f === "organization");
    const labels = [...new Set(fields.map((f) => FIELD_LABELS[f]).filter(Boolean))];
    facts.push({
      key: `change/${c.id}`,
      kind: "change",
      action: c.type === "item.created" ? "Fiche créée" : professional ? "Changement professionnel noté" : "Fiche modifiée",
      at: c.occurred_at,
      recordedAt: null,
      approximate: false,
      detail: labels.length ? labels.join(", ") : null,
      place: null,
      contextId: null,
      href: null,
      source: c.actor.startsWith("connector:") ? "Reçu d'iCloud" : "Dans SYLAS",
      exchange: false,
      encounter: false,
      encounterId: null,
    });
  }
  for (const l of links.rows)
    facts.push({
      key: `link/${l.id}`,
      kind: l.kind === "task" ? "task" : "document",
      action: l.kind === "task" ? "Tâche reliée" : "Document relié",
      at: l.created_at,
      recordedAt: null,
      approximate: false,
      detail: l.title,
      place: null,
      contextId: l.context_id,
      href: l.archived ? null : sourceHref(l.kind, l.id),
      source: l.archived ? "Archivé" : l.kind === "task" ? "Tâches" : "Documents",
      exchange: false,
      encounter: false,
      encounterId: null,
    });

  const byDate = (a: ActivityFact, b: ActivityFact) => b.at.getTime() - a.at.getTime() || a.key.localeCompare(b.key);
  const past = facts.filter((f) => f.at.getTime() <= now.getTime()).sort(byDate);
  upcoming.sort((a, b) => a.at.getTime() - b.at.getTime() || a.key.localeCompare(b.key));
  return {
    facts: past,
    upcoming,
    lastExchange: past.find((f) => f.exchange) ?? null,
    lastEncounter: past.find((f) => f.encounter) ?? null,
  };
}

/** Filtrer la chronologie : par type, par période (jours) et par projet. */
export function filterActivity(
  facts: ActivityFact[],
  filter: { type?: ActivityType | null; period?: ActivityPeriod | null; contextId?: string | null },
  now = new Date(),
): ActivityFact[] {
  const kinds = filter.type ? (ACTIVITY_TYPES[filter.type].kinds as readonly ActivityKind[]) : null;
  const days = filter.period ? ACTIVITY_PERIODS[filter.period] : null;
  const since = days ? now.getTime() - days * 86_400_000 : null;
  return facts.filter(
    (f) =>
      (!kinds || kinds.includes(f.kind)) &&
      (since === null || f.at.getTime() >= since) &&
      (!filter.contextId || f.contextId === filter.contextId),
  );
}
