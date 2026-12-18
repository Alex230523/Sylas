import { withTransaction, type Queryable } from "../lib/db";
import { emitEvent } from "../lib/events/events";
import { eventParticipantEmails } from "../domains/calendar/ics";
import { contextFromPeople, loadCirclePeople } from "../domains/calendar/circles";

// La logique des cercles vit dans le domaine de l'agenda : la fiche d'un rendez-vous s'en sert pour suggérer.
export { CIRCLE_CONTEXTS, contextFromPeople, type CirclePerson } from "../domains/calendar/circles";

/**
 * « Quel rendez-vous est quoi » (demande d'Alex du 17/12/2026) : un
 * rendez-vous rangé dans « Perso » passe dans Couple, Famille ou Amis quand le
 * carnet de contacts le dit — une personne invitée, ou nommée dans le titre,
 * dont l'étiquette est « partenaire », « famille » ou « ami ».
 *
 * Prudente : rien si deux cercles conviennent (la fiche du rendez-vous le
 * suggère alors, avec son motif), rien si la sous-casquette a disparu, et un
 * rendez-vous n'est examiné qu'une fois (l'événement `calendar.event_classified`
 * le marque, et le pose aussi quand Alex choisit lui-même la casquette) : si
 * Alex le remet dans « Perso », il y reste. Seul `items.context_id` change : rien ne part vers Apple Calendar.
 */
export async function classifyPersonalEvents(
  db: Queryable,
  now = new Date(),
  options: { dryRun?: boolean; actor?: `automation:${string}` } = {},
): Promise<string[]> {
  const available = new Set(
    (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE archived_at IS NULL AND parent_id = 'perso'`)).rows.map((r) => r.id),
  );
  if (available.size === 0) return [];
  // Une personne dans deux cercles ne dit rien de sûr : le rangement automatique l'écarte.
  const people = await loadCirclePeople(db, { strict: true, available });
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
