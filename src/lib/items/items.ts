import { z } from "zod";
import { AppError } from "../errors";
import { withTransaction, type Queryable } from "../db";
import type { Actor } from "../audit/audit";
import { emitEvent } from "../events/events";
import { ITEM_KIND_IDS } from "./kinds";

/**
 * Éléments universels (table items, ADR 0004).
 *
 * Toute création ou modification passe par ces fonctions : elles valident
 * l'entrée, écrivent l'élément ET son événement dans la même transaction.
 * Les modules métier (tâches, mails…) les appelleront avant d'écrire dans
 * leur propre table, avec le même client de transaction.
 */
export const itemInputSchema = z.object({
  kind: z.enum(ITEM_KIND_IDS),
  title: z.string().trim().min(1).max(500),
  summary: z.string().trim().max(5000).nullish(),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
  source: z
    .string()
    .regex(/^[a-z0-9][a-z0-9:_-]*$/)
    .default("sylas"),
  externalId: z.string().min(1).max(500).nullish(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  occurredAt: z.coerce.date().nullish(),
});

export type ItemInput = z.input<typeof itemInputSchema>;

export type Item = {
  id: string;
  kind: string;
  title: string;
  summary: string | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  source: string;
  external_id: string | null;
  metadata: Record<string, unknown>;
  occurred_at: Date | null;
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
};

const SELECT_ITEM = `
  SELECT i.id, i.kind, i.title, i.summary, i.context_id, c.label AS context_label, c.color AS context_color,
         i.source, i.external_id, i.metadata, i.occurred_at, i.created_at, i.updated_at, i.archived_at
    FROM items i
    LEFT JOIN contexts c ON c.id = i.context_id`;

export async function createItem(db: Queryable, input: ItemInput, actor: Actor): Promise<Item> {
  const data = itemInputSchema.parse(input);
  if (data.externalId && data.source === "sylas") {
    throw new AppError("INVALID_INPUT", "un identifiant externe exige une source externe");
  }
  return withTransaction(db, async (client) => {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO items (kind, title, summary, context_id, source, external_id, metadata, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        data.kind,
        data.title,
        data.summary ?? null,
        data.contextId ?? null,
        data.source,
        data.externalId ?? null,
        JSON.stringify(data.metadata),
        data.occurredAt ?? null,
      ],
    );
    const id = inserted.rows[0]!.id;
    await emitEvent(client, {
      type: "item.created",
      actor,
      itemId: id,
      payload: { kind: data.kind, source: data.source },
    });
    return (await getItem(client, id))!;
  });
}

/**
 * Crée ou met à jour un élément venu d'une source externe, repéré par
 * (source, identifiant externe). Une synchronisation rejouée ne crée jamais
 * de doublon. Retourne l'élément et ce qui s'est passé.
 */
export async function upsertExternalItem(
  db: Queryable,
  input: ItemInput & { source: string; externalId: string },
  actor: Actor,
): Promise<{ item: Item; outcome: "created" | "updated" | "unchanged" }> {
  const data = itemInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const existing = (
      await client.query<{
        id: string;
        title: string;
        summary: string | null;
        context_id: string | null;
        metadata: unknown;
        occurred_at: Date | null;
      }>(`SELECT id, title, summary, context_id, metadata, occurred_at FROM items WHERE source = $1 AND external_id = $2 FOR UPDATE`, [
        data.source,
        data.externalId,
      ])
    ).rows[0];
    if (!existing) return { item: await createItem(client, data, actor), outcome: "created" as const };
    const changed: string[] = [];
    if (existing.title !== data.title) changed.push("title");
    if ((existing.summary ?? null) !== (data.summary ?? null)) changed.push("summary");
    if ((existing.context_id ?? null) !== (data.contextId ?? null)) changed.push("context");
    if (JSON.stringify(existing.metadata) !== JSON.stringify(data.metadata)) changed.push("metadata");
    if ((existing.occurred_at?.getTime() ?? null) !== (data.occurredAt?.getTime() ?? null)) changed.push("occurredAt");
    if (!changed.length) return { item: (await getItem(client, existing.id))!, outcome: "unchanged" as const };
    await client.query(`UPDATE items SET title = $2, summary = $3, context_id = $4, metadata = $5, occurred_at = $6 WHERE id = $1`, [
      existing.id,
      data.title,
      data.summary ?? null,
      data.contextId ?? null,
      JSON.stringify(data.metadata),
      data.occurredAt ?? null,
    ]);
    await emitEvent(client, { type: "item.updated", actor, itemId: existing.id, payload: { fields: changed } });
    return { item: (await getItem(client, existing.id))!, outcome: "updated" as const };
  });
}

/**
 * Modification d'un élément. Un champ absent reste tel quel ; `null` vide un
 * champ facultatif. Retourne les noms des champs réellement changés.
 *
 * `emit: false` sert aux modules qui modifient aussi leur propre table dans la
 * même action (ex. une tâche : titre ET échéance) : ils émettent alors UN seul
 * événement `item.updated` avec la liste complète des champs.
 */
export const itemPatchSchema = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  summary: z.string().trim().max(5000).nullable().optional(),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullable()
    .optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  occurredAt: z.coerce.date().nullable().optional(),
});

export type ItemPatch = z.input<typeof itemPatchSchema>;

export async function updateItem(
  db: Queryable,
  id: string,
  patch: ItemPatch,
  actor: Actor,
  options: { emit?: boolean } = {},
): Promise<string[]> {
  const data = itemPatchSchema.parse(patch);
  return withTransaction(db, async (client) => {
    const current = (
      await client.query<{
        title: string;
        summary: string | null;
        context_id: string | null;
        metadata: unknown;
        occurred_at: Date | null;
      }>(`SELECT title, summary, context_id, metadata, occurred_at FROM items WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id])
    ).rows[0];
    if (!current) throw new AppError("NOT_FOUND");
    const next = {
      title: data.title ?? current.title,
      summary: data.summary === undefined ? current.summary : data.summary || null,
      contextId: data.contextId === undefined ? current.context_id : data.contextId,
      metadata: data.metadata ?? current.metadata,
      occurredAt: data.occurredAt === undefined ? current.occurred_at : data.occurredAt,
    };
    const fields: string[] = [];
    if (next.title !== current.title) fields.push("title");
    if (next.summary !== current.summary) fields.push("summary");
    if (next.contextId !== current.context_id) fields.push("context");
    if (JSON.stringify(next.metadata) !== JSON.stringify(current.metadata)) fields.push("metadata");
    if ((next.occurredAt?.getTime() ?? null) !== (current.occurred_at?.getTime() ?? null)) fields.push("occurredAt");
    if (!fields.length) return fields;
    await client.query(`UPDATE items SET title = $2, summary = $3, context_id = $4, metadata = $5, occurred_at = $6 WHERE id = $1`, [
      id,
      next.title,
      next.summary,
      next.contextId,
      JSON.stringify(next.metadata),
      next.occurredAt,
    ]);
    if (options.emit !== false) await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
    return fields;
  });
}

/**
 * Archive un élément venu d'une source qui l'a supprimé, et libère son
 * identifiant externe : si la source recrée un jour la même adresse, ce sera
 * un nouvel élément (l'ancien garde son historique et ses liens).
 */
export async function archiveExternalItem(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE items SET archived_at = now(), external_id = NULL WHERE id = $1 AND archived_at IS NULL`, [
      id,
    ]);
    if (!result.rowCount) return;
    await emitEvent(client, { type: "item.archived", actor, itemId: id, payload: {} });
  });
}

export async function getItem(db: Queryable, id: string): Promise<Item | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const result = await db.query<Item>(`${SELECT_ITEM} WHERE i.id = $1`, [id]);
  return result.rows[0];
}

export async function archiveItem(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE items SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "item.archived", actor, itemId: id, payload: {} });
  });
}

/** Derniers éléments modifiés (cockpit, tests). */
export async function listRecentItems(db: Queryable, limit = 20): Promise<Item[]> {
  const result = await db.query<Item>(`${SELECT_ITEM} WHERE i.archived_at IS NULL ORDER BY i.updated_at DESC LIMIT $1`, [
    Math.min(Math.max(limit, 1), 100),
  ]);
  return result.rows;
}

/** Nombre d'éléments actifs par contexte (cockpit). */
export async function countItemsByContext(db: Queryable): Promise<Map<string | null, number>> {
  const result = await db.query<{ context_id: string | null; count: number }>(
    `SELECT context_id, count(*)::int AS count FROM items WHERE archived_at IS NULL GROUP BY context_id`,
  );
  return new Map(result.rows.map((r) => [r.context_id, r.count]));
}
