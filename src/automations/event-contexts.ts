import { withTransaction, type Queryable } from "../lib/db";
import { emitEvent } from "../lib/events/events";
import { eventParticipantEmails } from "../domains/calendar/ics";

/**
 * « Quel rendez-vous est quoi » (demande d'Alex du 17/12/2026) : un
 * rendez-vous rangé dans « Perso » passe dans Couple, Famille ou Amis quand le
 * carnet de contacts le dit — une personne invitée, ou nommée dans le titre,
 * dont l'étiquette est « partenaire », « famille » ou « ami ».
 *
 * Prudente : rien si deux cercles conviennent, rien si la sous-casquette a
 * disparu, et un rendez-vous n'est examiné qu'une fois (l'événement
 * `calendar.event_classified` le marque) : si Alex le remet dans « Perso »,
 * il y reste. Seul `items.context_id` change : rien ne part vers Apple Calendar.
 */
export const CIRCLE_CONTEXTS = { partenaire: "couple", famille: "famille", ami: "amis" } as const;
type Circle = keyof typeof CIRCLE_CONTEXTS;

export type CirclePerson = { circle: Circle; names: string[]; emails: string[] };

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** La sous-casquette d'un rendez-vous, ou null si le carnet ne tranche pas. */
export function contextFromPeople(
  title: string,
  invited: readonly string[],
  people: readonly CirclePerson[],
): { contextId: string; via: "invite" | "name" } | null {
  const emails = new Set(invited.map((e) => e.toLowerCase()));
  const byInvite = new Set(people.filter((p) => p.emails.some((e) => emails.has(e.toLowerCase()))).map((p) => p.circle));
  if (byInvite.size === 1) return { contextId: CIRCLE_CONTEXTS[[...byInvite][0]!], via: "invite" };
  if (byInvite.size > 1) return null;
  const words = ` ${normalize(title).replace(/[^a-z0-9]+/g, " ")} `;
  const byName = new Set(
    people
      .filter((p) =>
        p.names.some(
          (n) =>
            n.length >= 3 &&
            words.includes(
              ` ${normalize(n)
                .replace(/[^a-z0-9]+/g, " ")
                .trim()} `,
            ),
        ),
      )
      .map((p) => p.circle),
  );
  return byName.size === 1 ? { contextId: CIRCLE_CONTEXTS[[...byName][0]!], via: "name" } : null;
}

export async function classifyPersonalEvents(
  db: Queryable,
  now = new Date(),
  options: { dryRun?: boolean; actor?: `automation:${string}` } = {},
): Promise<string[]> {
  const available = new Set(
    (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE archived_at IS NULL AND parent_id = 'perso'`)).rows.map((r) => r.id),
  );
  if (available.size === 0) return [];
  const people = (
    await db.query<{ given_name: string | null; family_name: string | null; title: string; tags: string[]; emails: string[] }>(
      `SELECT p.given_name, p.family_name, i.title, p.tags,
              coalesce(array_agg(e.email) FILTER (WHERE e.email IS NOT NULL), '{}') AS emails
         FROM crm_people p
         JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
         LEFT JOIN crm_emails e ON e.person_item_id = p.item_id
        WHERE p.tags && ARRAY['partenaire', 'famille', 'ami']
        GROUP BY p.item_id, p.given_name, p.family_name, i.title, p.tags`,
    )
  ).rows.flatMap((r): CirclePerson[] => {
    const circles = (Object.keys(CIRCLE_CONTEXTS) as Circle[]).filter((c) => r.tags.includes(c) && available.has(CIRCLE_CONTEXTS[c]));
    // Une personne dans deux cercles ne dit rien de sûr.
    if (circles.length !== 1) return [];
    return [{ circle: circles[0]!, names: [r.title, r.given_name ?? ""].filter(Boolean), emails: r.emails }];
  });
  if (people.length === 0) return [];
  const events = await db.query<{ item_id: string; title: string; ics: string }>(
    `SELECT i.id AS item_id, i.title, e.ics
       FROM calendar_events e
       JOIN items i ON i.id = e.item_id
      WHERE i.context_id = 'perso' AND i.archived_at IS NULL
        AND e.starts_at BETWEEN $1::timestamptz - interval '7 days' AND $1::timestamptz + interval '60 days'
        AND NOT EXISTS (SELECT 1 FROM events ev WHERE ev.item_id = i.id AND ev.type = 'calendar.event_classified')
      ORDER BY e.starts_at
      LIMIT 500`,
    [now],
  );
  const classified: string[] = [];
  for (const event of events.rows) {
    let invited: string[] = [];
    try {
      invited = eventParticipantEmails(event.ics);
    } catch {
      invited = [];
    }
    const found = contextFromPeople(event.title, invited, people);
    if (!found) continue;
    classified.push(event.item_id);
    if (options.dryRun) continue;
    await withTransaction(db, async (client) => {
      await client.query(`UPDATE items SET context_id = $2 WHERE id = $1 AND context_id = 'perso'`, [event.item_id, found.contextId]);
      await emitEvent(client, {
        type: "calendar.event_classified",
        actor: options.actor ?? "automation:casquettes-perso",
        itemId: event.item_id,
        payload: found,
      });
    });
  }
  return classified;
}
