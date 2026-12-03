import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { RELATIONSHIP_KIND_IDS, type RelationshipKind } from "./format";

/**
 * Relations entre deux personnes (famille, partenaire, amis, collègues…).
 * Une seule ligne par paire, lue pareil depuis les deux fiches ; le libellé
 * libre précise (« sœur », « coach de l'équipe »).
 */
export type Relationship = {
  id: string;
  kind: RelationshipKind;
  label: string | null;
  other: { id: string; name: string };
};

export async function listRelationships(db: Queryable, personId: string): Promise<Relationship[]> {
  if (!z.uuid().safeParse(personId).success) return [];
  const rows = await db.query<{ id: string; kind: RelationshipKind; label: string | null; other_id: string; other_name: string }>(
    `SELECT r.id, r.kind, r.label, o.id AS other_id, o.title AS other_name
       FROM crm_relationships r
       JOIN items o ON o.id = CASE WHEN r.person_item_id = $1 THEN r.other_item_id ELSE r.person_item_id END
      WHERE (r.person_item_id = $1 OR r.other_item_id = $1) AND o.archived_at IS NULL
      ORDER BY r.kind, lower(o.title)`,
    [personId],
  );
  return rows.rows.map((r) => ({ id: r.id, kind: r.kind, label: r.label, other: { id: r.other_id, name: r.other_name } }));
}

export const relationshipInputSchema = z.object({
  otherId: z.uuid(),
  kind: z.enum(RELATIONSHIP_KIND_IDS),
  label: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v || null),
});

export async function addRelationship(
  db: Queryable,
  personId: string,
  input: z.input<typeof relationshipInputSchema>,
  actor: Actor,
): Promise<Relationship> {
  const data = relationshipInputSchema.parse(input);
  if (!z.uuid().safeParse(personId).success) throw new AppError("NOT_FOUND");
  if (data.otherId === personId) throw new AppError("INVALID_INPUT", "une personne ne se relie pas à elle-même");
  return withTransaction(db, async (client) => {
    const found = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE p.item_id = ANY($1::uuid[]) AND i.archived_at IS NULL`,
      [[personId, data.otherId]],
    );
    if (found.rows[0]!.count !== 2) throw new AppError("NOT_FOUND", "personne introuvable");
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO crm_relationships (person_item_id, other_item_id, kind, label) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING RETURNING id`,
      [personId, data.otherId, data.kind, data.label],
    );
    if (!inserted.rows[0]) throw new AppError("CONFLICT", "ces deux personnes sont déjà reliées");
    for (const id of [personId, data.otherId]) {
      await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: ["relationships"] } });
    }
    return (await listRelationships(client, personId)).find((r) => r.id === inserted.rows[0]!.id)!;
  });
}

export async function removeRelationship(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ person_item_id: string; other_item_id: string }>(
        `DELETE FROM crm_relationships WHERE id = $1 RETURNING person_item_id, other_item_id`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    for (const itemId of [row.person_item_id, row.other_item_id]) {
      await emitEvent(client, { type: "item.updated", actor, itemId, payload: { fields: ["relationships"] } });
    }
  });
}
