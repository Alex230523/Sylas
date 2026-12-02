import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { MANUAL_INTERACTION_KINDS, type InteractionKind } from "./format";
import { peopleByEmails } from "./people";

/**
 * Historique des échanges d'une personne.
 *
 * - Automatique : mails reçus d'elle, mails envoyés à elle, rendez-vous où elle
 *   est invitée. Le CRM ne lit pas les tables des mails ni de l'agenda : la
 *   règle « Historique des échanges » (src/automations) les lui donne par les
 *   fonctions publiques de ces modules, et il les range ici (idempotent : un
 *   mail ou un rendez-vous ne compte qu'une fois par personne).
 * - À la main : appel, message, rencontre, note (avec ce qu'Alex a écrit).
 *
 * « Dernier échange » = le plus récent qui n'est pas dans le futur.
 */
export type Interaction = {
  id: string;
  personId: string;
  occurredAt: Date;
  kind: InteractionKind;
  note: string | null;
  source: { id: string; kind: string; title: string } | null;
};

export async function listInteractions(db: Queryable, personId: string, limit = 50): Promise<Interaction[]> {
  if (!z.uuid().safeParse(personId).success) return [];
  const rows = await db.query<{
    id: string;
    person_item_id: string;
    occurred_at: Date;
    kind: InteractionKind;
    note: string | null;
    source_id: string | null;
    source_kind: string | null;
    source_title: string | null;
  }>(
    `SELECT x.id::text, x.person_item_id, x.occurred_at, x.kind, x.note, s.id AS source_id, s.kind AS source_kind, s.title AS source_title
       FROM crm_interactions x LEFT JOIN items s ON s.id = x.source_item_id AND s.archived_at IS NULL
      WHERE x.person_item_id = $1 AND (x.source_item_id IS NULL OR s.id IS NOT NULL)
      ORDER BY x.occurred_at DESC
      LIMIT $2`,
    [personId, Math.min(Math.max(limit, 1), 200)],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    personId: r.person_item_id,
    occurredAt: r.occurred_at,
    kind: r.kind,
    note: r.note,
    source: r.source_id ? { id: r.source_id, kind: r.source_kind!, title: r.source_title! } : null,
  }));
}

/** Recalcule le « dernier échange » de ces personnes. */
export async function refreshLastInteraction(client: Queryable, personIds: string[]): Promise<void> {
  if (!personIds.length) return;
  await client.query(
    `UPDATE crm_people p
        SET last_interaction_at = (SELECT max(x.occurred_at) FROM crm_interactions x
                                    WHERE x.person_item_id = p.item_id AND x.occurred_at <= now())
      WHERE p.item_id = ANY($1::uuid[])`,
    [[...new Set(personIds)]],
  );
}

export const interactionNoteSchema = z.object({
  kind: z.enum(MANUAL_INTERACTION_KINDS),
  occurredAt: z.coerce.date(),
  note: z.string().trim().min(1).max(2000),
});

export async function addInteractionNote(
  db: Queryable,
  personId: string,
  input: z.input<typeof interactionNoteSchema>,
  actor: Actor,
): Promise<Interaction> {
  const data = interactionNoteSchema.parse(input);
  if (!z.uuid().safeParse(personId).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const person = (
      await client.query(`SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL`, [
        personId,
      ])
    ).rows[0];
    if (!person) throw new AppError("NOT_FOUND");
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO crm_interactions (person_item_id, occurred_at, kind, note) VALUES ($1, $2, $3, $4) RETURNING id::text`,
        [personId, data.occurredAt, data.kind, data.note],
      )
    ).rows[0]!.id;
    await refreshLastInteraction(client, [personId]);
    await emitEvent(client, { type: "crm.interaction_recorded", actor, itemId: personId, payload: { kind: data.kind } });
    return (await listInteractions(client, personId, 200)).find((x) => x.id === id)!;
  });
}

/** Retire un échange noté à la main (les échanges automatiques suivent leur mail ou leur rendez-vous). */
export async function deleteInteractionNote(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!/^\d{1,18}$/.test(id)) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ person_item_id: string }>(
        `DELETE FROM crm_interactions WHERE id = $1 AND source_item_id IS NULL RETURNING person_item_id`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    await refreshLastInteraction(client, [row.person_item_id]);
    await emitEvent(client, { type: "item.updated", actor, itemId: row.person_item_id, payload: { fields: ["interactions"] } });
  });
}

/** Un échange repéré ailleurs (mail, rendez-vous), avec les adresses des personnes concernées. */
export type AutomaticInteraction = {
  sourceItemId: string;
  kind: "mail_received" | "mail_sent" | "meeting";
  occurredAt: Date;
  emails: string[];
};

/**
 * Range des échanges automatiques. `onlyPeople` limite aux personnes dont
 * l'historique se reconstruit ; `excludeEmails` écarte les adresses d'Alex
 * (sa propre fiche ne doit pas compter chaque mail). Retourne le nombre
 * d'échanges ajoutés.
 */
export async function recordAutomaticInteractions(
  client: PoolClient,
  entries: AutomaticInteraction[],
  options: { onlyPeople?: Set<string>; excludeEmails?: Set<string> } = {},
): Promise<number> {
  if (!entries.length) return 0;
  const exclude = options.excludeEmails ?? new Set<string>();
  const byEmail = await peopleByEmails(
    client,
    entries.flatMap((e) => e.emails).filter((e) => !exclude.has(e.toLowerCase())),
  );
  // Une ligne par personne et par élément d'origine : pour une série de
  // rendez-vous, la dernière occurrence passée (sinon la prochaine).
  const now = Date.now();
  const byKey = new Map<string, { person: string; at: Date; kind: string; source: string }>();
  for (const entry of entries) {
    const people = new Set(entry.emails.flatMap((e) => (exclude.has(e.toLowerCase()) ? [] : (byEmail.get(e.toLowerCase()) ?? []))));
    for (const person of people) {
      if (options.onlyPeople && !options.onlyPeople.has(person)) continue;
      const key = `${person}|${entry.sourceItemId}`;
      const known = byKey.get(key);
      const at = entry.occurredAt.getTime();
      const better =
        !known ||
        (at <= now && (known.at.getTime() > now || at > known.at.getTime())) ||
        (at > now && known.at.getTime() > now && at < known.at.getTime());
      if (better) byKey.set(key, { person, at: entry.occurredAt, kind: entry.kind, source: entry.sourceItemId });
    }
  }
  const rows = [...byKey.values()];
  if (!rows.length) return 0;
  const inserted = await client.query<{ person_item_id: string }>(
    `INSERT INTO crm_interactions (person_item_id, occurred_at, kind, source_item_id)
     SELECT * FROM unnest($1::uuid[], $2::timestamptz[], $3::text[], $4::uuid[])
     ON CONFLICT (person_item_id, source_item_id) WHERE source_item_id IS NOT NULL
       DO UPDATE SET occurred_at = EXCLUDED.occurred_at
       WHERE crm_interactions.occurred_at IS DISTINCT FROM EXCLUDED.occurred_at
     RETURNING person_item_id`,
    [rows.map((r) => r.person), rows.map((r) => r.at), rows.map((r) => r.kind), rows.map((r) => r.source)],
  );
  await refreshLastInteraction(
    client,
    inserted.rows.map((r) => r.person_item_id),
  );
  return inserted.rowCount ?? 0;
}

/** Personnes dont l'historique est à reconstruire (nouvelles, ou adresses changées), avec leurs adresses. */
export async function peopleToIndex(db: Queryable, limit = 500): Promise<{ id: string; emails: string[] }[]> {
  const rows = await db.query<{ item_id: string; emails: string[] }>(
    `SELECT p.item_id, coalesce(array_agg(e.email) FILTER (WHERE e.email IS NOT NULL), '{}') AS emails
       FROM crm_people p JOIN items i ON i.id = p.item_id
       LEFT JOIN crm_emails e ON e.person_item_id = p.item_id
      WHERE p.interactions_indexed_at IS NULL AND i.archived_at IS NULL
      GROUP BY p.item_id
      LIMIT $1`,
    [limit],
  );
  return rows.rows.map((r) => ({ id: r.item_id, emails: r.emails }));
}

export async function markIndexed(client: Queryable, personIds: string[], at: Date): Promise<void> {
  if (!personIds.length) return;
  await client.query(
    `UPDATE crm_people SET interactions_indexed_at = $2 WHERE item_id = ANY($1::uuid[]) AND interactions_indexed_at IS NULL`,
    [personIds, at],
  );
}
