import { z } from "zod";
import { AppError } from "../errors";
import { withTransaction, type Queryable } from "../db";
import type { Actor } from "../audit/audit";
import { emitEvent } from "../events/events";
import { normalizeLink, RELATION_IDS, relationLabel } from "./relations";

/**
 * Liens universels entre éléments (table item_links, ADR 0004).
 *
 * N'importe quel élément peut être relié à n'importe quel autre : une tâche à
 * l'événement qu'elle prépare, un mail à la personne qui l'a envoyé, une
 * transaction au voyage qu'elle a payé. Les liens sont des données comme les
 * autres : ils ont leur événement et apparaissent dans le journal.
 */
export const linkInputSchema = z.object({
  fromItemId: z.uuid(),
  toItemId: z.uuid(),
  relation: z.enum(RELATION_IDS).default("related"),
  note: z.string().trim().max(500).nullish(),
});

export type LinkInput = z.input<typeof linkInputSchema>;

export type Link = {
  id: string;
  from_item_id: string;
  to_item_id: string;
  relation: string;
  note: string | null;
  created_by: string;
  created_at: Date;
};

/**
 * Crée un lien. Un lien déjà existant n'est pas dupliqué : la fonction le
 * retourne avec `created: false`.
 */
export async function linkItems(db: Queryable, input: LinkInput, actor: Actor): Promise<{ link: Link; created: boolean }> {
  const data = linkInputSchema.parse(input);
  if (data.fromItemId === data.toItemId) throw new AppError("INVALID_INPUT", "un élément ne se lie pas à lui-même");
  const { from, to } = normalizeLink(data.fromItemId, data.toItemId, data.relation);
  return withTransaction(db, async (client) => {
    const found = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM items WHERE id = ANY($1::uuid[])`, [
      [from, to],
    ]);
    if (found.rows[0]!.count !== 2) throw new AppError("NOT_FOUND", "élément introuvable");
    const inserted = await client.query<Link>(
      `INSERT INTO item_links (from_item_id, to_item_id, relation, note, created_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (from_item_id, to_item_id, relation) DO NOTHING
       RETURNING id, from_item_id, to_item_id, relation, note, created_by, created_at`,
      [from, to, data.relation, data.note ?? null, actor],
    );
    const link = inserted.rows[0];
    if (!link) {
      const existing = await client.query<Link>(
        `SELECT id, from_item_id, to_item_id, relation, note, created_by, created_at
           FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = $3`,
        [from, to, data.relation],
      );
      return { link: existing.rows[0]!, created: false };
    }
    await emitEvent(client, {
      type: "link.created",
      actor,
      itemId: from,
      payload: { linkId: link.id, fromItemId: from, toItemId: to, relation: data.relation },
    });
    return { link, created: true };
  });
}

export async function unlinkItems(db: Queryable, linkId: string, actor: Actor): Promise<Link> {
  if (!z.uuid().safeParse(linkId).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const deleted = await client.query<Link>(
      `DELETE FROM item_links WHERE id = $1
       RETURNING id, from_item_id, to_item_id, relation, note, created_by, created_at`,
      [linkId],
    );
    const link = deleted.rows[0];
    if (!link) throw new AppError("NOT_FOUND");
    await emitEvent(client, {
      type: "link.deleted",
      actor,
      itemId: link.from_item_id,
      payload: { linkId: link.id, fromItemId: link.from_item_id, toItemId: link.to_item_id, relation: link.relation },
    });
    return link;
  });
}

/** Un lien vu depuis un élément donné, avec l'élément d'en face. */
export type LinkedItem = {
  linkId: string;
  relation: string;
  /** Libellé lu depuis l'élément consulté (« Prépare », « Préparé par »…). */
  label: string;
  outgoing: boolean;
  note: string | null;
  createdBy: string;
  createdAt: Date;
  item: { id: string; kind: string; title: string; contextId: string | null; archived: boolean };
};

export async function listLinks(db: Queryable, itemId: string): Promise<LinkedItem[]> {
  if (!z.uuid().safeParse(itemId).success) return [];
  const result = await db.query<{
    id: string;
    relation: string;
    note: string | null;
    created_by: string;
    created_at: Date;
    outgoing: boolean;
    other_id: string;
    other_kind: string;
    other_title: string;
    other_context: string | null;
    other_archived: boolean;
  }>(
    `SELECT l.id, l.relation, l.note, l.created_by, l.created_at,
            (l.from_item_id = $1) AS outgoing,
            o.id AS other_id, o.kind AS other_kind, o.title AS other_title,
            o.context_id AS other_context, (o.archived_at IS NOT NULL) AS other_archived
       FROM item_links l
       JOIN items o ON o.id = CASE WHEN l.from_item_id = $1 THEN l.to_item_id ELSE l.from_item_id END
      WHERE l.from_item_id = $1 OR l.to_item_id = $1
      ORDER BY l.relation, l.created_at`,
    [itemId],
  );
  return result.rows.map((r) => ({
    linkId: r.id,
    relation: r.relation,
    // Une relation symétrique se lit pareil des deux côtés, quel que soit l'ordre de stockage.
    label: relationLabel(r.relation, r.outgoing),
    outgoing: r.outgoing,
    note: r.note,
    createdBy: r.created_by,
    createdAt: r.created_at,
    item: { id: r.other_id, kind: r.other_kind, title: r.other_title, contextId: r.other_context, archived: r.other_archived },
  }));
}
