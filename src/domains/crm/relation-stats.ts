import type { Queryable } from "../../lib/db";
import { addDays, localDate } from "../../lib/time";

/**
 * Statistiques de relation (V7, choix 32, étape 14A) : des repères comptés à la demande, jamais gardés, jamais montrés
 * dans l'annuaire. Aucun niveau d'amitié n'en est tiré, aucune étiquette n'en dépend. Les envois en nombre et les
 * notifications sont écartés, un même mail ou événement compte une fois, et ce qui manque est dit.
 */
export type ChannelStats = {
  channel: "mail" | "message" | "call";
  /** « WhatsApp, Slack » pour les messages. */
  platforms: string[];
  received: number;
  sent: number;
  /** Appels : ni reçu ni envoyé, seulement notés. */
  total: number;
  first: Date | null;
  last: Date | null;
};
export type RelationStats = {
  channels: ChannelStats[];
  /** Rencontres confirmées et rendez-vous passés, chaque événement une fois. */
  meetings: { met: number; planned: number; first: Date | null; last: Date | null };
  lastContact: Date | null;
  daysSince: number | null;
  /** Jours où vous vous êtes parlé ou vus, sur les douze derniers mois. */
  activeDays: number;
  /** Première trace connue, tous canaux confondus. */
  since: Date | null;
  waiting: { fromThem: number; fromMe: number };
  gaps: string[];
};

const STALE_MS = 86_400_000;
const min = (dates: (Date | null)[]) => dates.reduce<Date | null>((a, b) => (b && (!a || b < a) ? b : a), null);
const max = (dates: (Date | null)[]) => dates.reduce<Date | null>((a, b) => (b && (!a || b > a) ? b : a), null);

export async function relationStats(db: Queryable, personId: string, options: { messagesOn: boolean; now?: Date }): Promise<RelationStats> {
  const now = options.now ?? new Date();
  const yearAgo = addDays(localDate(now), -365);
  // Un mail relevé dans deux comptes porte le même Message-ID : il compte une fois.
  const mails = db.query<{ day: string; at: Date; incoming: boolean }>(
    `SELECT DISTINCT ON (coalesce(m.message_id_header, m.item_id::text))
            to_char(x.occurred_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day, x.occurred_at AS at, x.kind = 'mail_received' AS incoming
       FROM crm_interactions x JOIN mail_messages m ON m.item_id = x.source_item_id
      WHERE x.person_item_id = $1 AND x.kind IN ('mail_received', 'mail_sent') AND x.occurred_at <= $2
        AND NOT m.is_bulk AND m.list_id IS NULL AND m.list_unsubscribe IS NULL AND m.folder NOT IN ('spam', 'trash', 'drafts')
      ORDER BY coalesce(m.message_id_header, m.item_id::text), x.occurred_at`,
    [personId, now],
  );
  const threads = options.messagesOn
    ? db.query<{ platform: string; day: string; received: number; sent: number; first: Date; last: Date }>(
        `SELECT a.platform, to_char(m.sent_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day,
                count(*) FILTER (WHERE m.direction = 'in')::int AS received, count(*) FILTER (WHERE m.direction = 'out')::int AS sent,
                min(m.sent_at) AS first, max(m.sent_at) AS last
           FROM message_entries m JOIN message_threads t ON t.id = m.thread_id JOIN message_accounts a ON a.id = t.account_id
          WHERE t.person_id = $1 AND t.kind = 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL AND m.deleted_at IS NULL AND m.sent_at <= $2
          GROUP BY a.platform, day`,
        [personId, now],
      )
    : Promise.resolve({ rows: [] });
  const [mailRows, messageRows, noted, events, followups, unanswered, partial, stale] = await Promise.all([
    mails,
    threads,
    // Notés à la main : appels, messages et rendez-vous sans source.
    db.query<{ kind: string; at: Date }>(
      `SELECT kind, occurred_at AS at FROM crm_interactions
        WHERE person_item_id = $1 AND source_item_id IS NULL AND kind IN ('call', 'message', 'meeting') AND occurred_at <= $2`,
      [personId, now],
    ),
    db.query<{ event_id: string | null; at: Date; met: boolean; remote: boolean }>(
      `SELECT x.event_item_id AS event_id, coalesce(x.occurrence_start, x.occurred_at) AS at, true AS met, false AS remote
         FROM crm_encounters x JOIN crm_encounter_people p ON p.encounter_id = x.id AND p.person_id = $1 WHERE x.occurred_at <= $2
       UNION ALL
       SELECT c.event_item_id, c.occurrence_start, c.met = 'met', c.met <> 'met'
         FROM calendar_participants c WHERE c.person_item_id = $1 AND (c.met = 'met' OR c.presence = 'remote') AND c.occurrence_start <= $2
       UNION ALL
       SELECT x.source_item_id, x.occurred_at, false, false FROM crm_interactions x JOIN calendar_events e ON e.item_id = x.source_item_id
        WHERE x.person_item_id = $1 AND x.kind = 'meeting' AND x.occurred_at <= $2 AND e.status <> 'cancelled'`,
      [personId, now],
    ),
    db.query<{ n: number }>(
      `SELECT count(DISTINCT f.id)::int AS n FROM mail_followups f JOIN mail_followup_recipients r ON r.followup_id = f.id AND r.state IN ('waiting', 'auto')
        WHERE f.status <> 'closed' AND r.address IN (SELECT email FROM crm_emails WHERE person_item_id = $1)`,
      [personId],
    ),
    options.messagesOn
      ? db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM message_threads t
            WHERE t.person_id = $1 AND t.kind = 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL
              AND (SELECT e.direction FROM message_entries e WHERE e.thread_id = t.id AND e.deleted_at IS NULL ORDER BY e.sort_key DESC, e.id DESC LIMIT 1) = 'in'`,
          [personId],
        )
      : Promise.resolve({ rows: [{ n: 0 }] }),
    options.messagesOn
      ? db.query<{ platform: string }>(
          `SELECT DISTINCT a.platform FROM message_threads t JOIN message_accounts a ON a.id = t.account_id
            WHERE t.person_id = $1 AND t.kind = 'direct' AND NOT t.private_mode AND t.excluded_at IS NULL AND coalesce(t.history_complete_at, a.history_complete_at) IS NULL ORDER BY 1`,
          [personId],
        )
      : Promise.resolve({ rows: [] }),
    db.query<{ label: string }>(
      `SELECT label FROM connectors WHERE kind IN ('gmail', 'outlook-graph') AND enabled AND (last_success_at IS NULL OR last_success_at < $1) ORDER BY label`,
      [new Date(now.getTime() - STALE_MS)],
    ),
  ]);

  const days = new Set<string>();
  const seen = (day: string) => day > yearAgo && days.add(day);
  for (const m of mailRows.rows) seen(m.day);
  for (const m of messageRows.rows) seen(m.day);
  for (const x of noted.rows) if (x.kind !== "meeting") seen(localDate(x.at));

  // Un événement d'un jour donné compte une fois : confirmé s'il l'est quelque part, sinon rendez-vous passé.
  const byEvent = new Map<string, { at: Date; met: boolean; remote: boolean }>();
  events.rows.forEach((e, i) => {
    const key = e.event_id ? `${e.event_id}@${localDate(e.at)}` : `seul-${i}`;
    const known = byEvent.get(key);
    byEvent.set(key, { at: known?.at ?? e.at, met: Boolean(known?.met) || e.met, remote: Boolean(known?.remote) || e.remote });
  });
  for (const [i, x] of noted.rows.entries()) if (x.kind === "meeting") byEvent.set(`note-${i}`, { at: x.at, met: false, remote: false });
  const all = [...byEvent.values()];
  const met = all.filter((e) => e.met);
  // Un simple rendez-vous passé ne prouve aucun contact : seuls une rencontre ou une présence confirmées en sont un.
  const confirmed = all.filter((e) => e.met || e.remote);
  for (const e of confirmed) seen(localDate(e.at));

  const mail: ChannelStats = {
    channel: "mail",
    platforms: [],
    received: mailRows.rows.filter((m) => m.incoming).length,
    sent: mailRows.rows.filter((m) => !m.incoming).length,
    total: mailRows.rows.length,
    first: min(mailRows.rows.map((m) => m.at)),
    last: max(mailRows.rows.map((m) => m.at)),
  };
  const sum = (key: "received" | "sent") => messageRows.rows.reduce((n, m) => n + m[key], 0);
  const notedMessages = noted.rows.filter((x) => x.kind === "message").map((x) => x.at);
  const message: ChannelStats = {
    channel: "message",
    platforms: [...new Set(messageRows.rows.map((m) => m.platform))].sort(),
    received: sum("received"),
    sent: sum("sent"),
    total: sum("received") + sum("sent") + notedMessages.length,
    first: min([...messageRows.rows.map((m) => m.first), ...notedMessages]),
    last: max([...messageRows.rows.map((m) => m.last), ...notedMessages]),
  };
  const calls = noted.rows.filter((x) => x.kind === "call").map((x) => x.at);
  const call: ChannelStats = {
    channel: "call",
    platforms: [],
    received: 0,
    sent: 0,
    total: calls.length,
    first: min(calls),
    last: max(calls),
  };
  const channels = [mail, message, call];
  const lastContact = max([...channels.map((c) => c.last), ...confirmed.map((e) => e.at)]);
  const gaps = [
    ...stale.rows.map((r) => `${r.label} : pas relevé depuis plus d'un jour.`),
    ...(options.messagesOn ? [] : ["Messages : module éteint, rien n'est compté."]),
    ...partial.rows.map((r) => `${r.platform} : l'historique n'est peut-être pas complet.`),
    "Appels : seulement ceux que tu as notés.",
    "Groupes, conversations privées ou exclues : jamais comptés.",
  ];
  return {
    channels,
    meetings: {
      met: met.length,
      planned: all.length - met.length,
      first: min(all.map((e) => e.at)),
      last: max(all.map((e) => e.at)),
    },
    lastContact,
    daysSince: lastContact ? Math.round((Date.parse(localDate(now)) - Date.parse(localDate(lastContact))) / 86_400_000) : null,
    activeDays: days.size,
    since: min([...channels.map((c) => c.first), ...all.map((e) => e.at)]),
    waiting: { fromThem: followups.rows[0]!.n, fromMe: unanswered.rows[0]!.n },
    gaps,
  };
}
