import { z } from "zod";
import { AppError } from "../errors";
import { withTransaction, type Queryable } from "../db";
import { audit, type Actor } from "../audit/audit";

/**
 * Contextes (Perso, Tigerstorm, Powerchair Manager, Prêt, Volte, Homestead,
 * Santé…). Chaque élément peut porter un contexte ; l'agenda les utilisera pour
 * ses couleurs et le méga hub pour séparer les projets. Les contextes de départ
 * sont créés par la migration 0003.
 */
export type Context = {
  id: string;
  label: string;
  color: string;
  position: number;
  archived_at: Date | null;
};

const slug = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "minuscules, chiffres et tirets");
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "couleur #RRGGBB");

export const contextCreateSchema = z.object({
  id: slug,
  label: z.string().trim().min(1).max(60),
  color,
});

export const contextUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(60).optional(),
    color: color.optional(),
    position: z.number().int().min(0).max(10_000).optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export async function listContexts(db: Queryable, options: { includeArchived?: boolean } = {}): Promise<Context[]> {
  const result = await db.query<Context>(
    `SELECT id, label, color, position, archived_at FROM contexts
      WHERE $1 OR archived_at IS NULL
      ORDER BY position, label`,
    [options.includeArchived ?? false],
  );
  return result.rows;
}

export async function createContext(db: Queryable, input: z.input<typeof contextCreateSchema>, actor: Actor): Promise<Context> {
  const data = contextCreateSchema.parse(input);
  return withTransaction(db, async (client) => {
    const result = await client.query<Context>(
      `INSERT INTO contexts (id, label, color, position)
       VALUES ($1, $2, $3, (SELECT coalesce(max(position), 0) + 10 FROM contexts))
       ON CONFLICT (id) DO NOTHING
       RETURNING id, label, color, position, archived_at`,
      [data.id, data.label, data.color],
    );
    const context = result.rows[0];
    if (!context) throw new AppError("CONFLICT", "ce contexte existe déjà");
    await audit(client, { actor, action: "settings.context_created", target: context.id, details: { label: context.label } });
    return context;
  });
}

export async function updateContext(db: Queryable, id: string, input: z.input<typeof contextUpdateSchema>, actor: Actor): Promise<Context> {
  const data = contextUpdateSchema.parse(input);
  return withTransaction(db, async (client) => {
    const result = await client.query<Context>(
      `UPDATE contexts SET
         label = coalesce($2, label),
         color = coalesce($3, color),
         position = coalesce($4, position),
         archived_at = CASE WHEN $5::boolean IS NULL THEN archived_at
                            WHEN $5 THEN coalesce(archived_at, now())
                            ELSE NULL END
       WHERE id = $1
       RETURNING id, label, color, position, archived_at`,
      [id, data.label ?? null, data.color ?? null, data.position ?? null, data.archived ?? null],
    );
    const context = result.rows[0];
    if (!context) throw new AppError("NOT_FOUND");
    await audit(client, { actor, action: "settings.context_updated", target: id, details: { fields: Object.keys(data) } });
    return context;
  });
}
