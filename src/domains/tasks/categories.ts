import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";

/**
 * Catégories des tâches (menu déroulant) : Administratif, Appels, Courses…
 * Simples réglages d'Alex : pas d'élément ni d'événement, comme les modules.
 */
export type TaskCategory = { id: string; label: string; position: number; archived: boolean };

const slug = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "minuscules, chiffres et tirets");

export const categoryCreateSchema = z.object({ id: slug, label: z.string().trim().min(1).max(60) });
export const categoryUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(60).optional(),
    position: z.number().int().min(0).max(10_000).optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export async function listCategories(db: Queryable, options: { includeArchived?: boolean } = {}): Promise<TaskCategory[]> {
  const rows = await db.query<{ id: string; label: string; position: number; archived: boolean }>(
    `SELECT id, label, position, archived_at IS NOT NULL AS archived FROM task_categories
      WHERE $1 OR archived_at IS NULL ORDER BY position, label`,
    [options.includeArchived ?? false],
  );
  return rows.rows;
}

export async function createCategory(db: Queryable, input: z.input<typeof categoryCreateSchema>, actor: Actor): Promise<TaskCategory> {
  const data = categoryCreateSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<TaskCategory>(
        `INSERT INTO task_categories (id, label, position)
       VALUES ($1, $2, (SELECT coalesce(max(position), 0) + 10 FROM task_categories))
       ON CONFLICT (id) DO NOTHING
       RETURNING id, label, position, false AS archived`,
        [data.id, data.label],
      )
    ).rows[0];
    if (!row) throw new AppError("CONFLICT", "cet identifiant de catégorie existe déjà");
    await emitEvent(client, { type: "task_category.changed", actor, payload: { categoryId: row.id, action: "created" } });
    return row;
  });
}

export async function updateCategory(
  db: Queryable,
  id: string,
  input: z.input<typeof categoryUpdateSchema>,
  actor: Actor,
): Promise<TaskCategory> {
  const data = categoryUpdateSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<TaskCategory>(
        `UPDATE task_categories SET
         label = coalesce($2, label),
         position = coalesce($3, position),
         archived_at = CASE WHEN $4::boolean IS NULL THEN archived_at WHEN $4 THEN coalesce(archived_at, now()) ELSE NULL END
       WHERE id = $1
       RETURNING id, label, position, archived_at IS NOT NULL AS archived`,
        [id, data.label ?? null, data.position ?? null, data.archived ?? null],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "task_category.changed", actor, payload: { categoryId: row.id, action: "updated" } });
    return row;
  });
}
