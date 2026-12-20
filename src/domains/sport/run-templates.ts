import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { RUN_KIND_IDS, RUN_KINDS, RUN_PRESETS, runBlocksSchema, type RunBlock, type RunKind } from "./running";

/**
 * Modèles de sortie de course (plan unique 42) : footing, fractionné, tempo,
 * sortie longue. Comme une séance type de la salle, c'est un modèle : une
 * séance faite en garde un instantané (`workouts.run_snapshot`).
 */
export type RunTemplate = { id: string; kind: RunKind; name: string; blocks: RunBlock[]; notes: string | null };

/** Ce qu'était le modèle de sortie le jour de la séance. */
export type RunSnapshot = { version: 1; templateId: string; name: string; kind: RunKind; blocks: RunBlock[] };

export const runTemplateInputSchema = z.object({
  kind: z.enum(RUN_KIND_IDS),
  name: z.string().trim().min(1).max(80),
  blocks: runBlocksSchema,
  notes: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => v || null),
});

export async function listRunTemplates(db: Queryable): Promise<RunTemplate[]> {
  return (
    await db.query<{ id: string; kind: RunKind; name: string; blocks: RunBlock[]; notes: string | null }>(
      `SELECT id, kind, name, blocks, notes FROM sport_run_templates WHERE archived_at IS NULL
        ORDER BY array_position(ARRAY['easy', 'intervals', 'tempo', 'long'], kind), lower(name)`,
    )
  ).rows;
}

export async function getRunTemplate(db: Queryable, id: string): Promise<RunTemplate | null> {
  if (!z.uuid().safeParse(id).success) return null;
  return (
    (
      await db.query<RunTemplate>(`SELECT id, kind, name, blocks, notes FROM sport_run_templates WHERE id = $1 AND archived_at IS NULL`, [
        id,
      ])
    ).rows[0] ?? null
  );
}

async function changed(db: Queryable, actor: Actor, verb: "created" | "updated" | "archived", id: string) {
  await audit(db, { actor, action: `sport.run_template_${verb}`, target: id });
  await emitEvent(db, { type: "sport.plan_changed", actor, payload: { what: "run_template", verb } });
}

export async function createRunTemplate(db: Queryable, input: z.input<typeof runTemplateInputSchema>, actor: Actor): Promise<string> {
  const data = runTemplateInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO sport_run_templates (kind, name, blocks, notes) VALUES ($1, $2, $3, $4) RETURNING id`,
        [data.kind, data.name, JSON.stringify(data.blocks), data.notes],
      )
    ).rows[0]!.id;
    await changed(client, actor, "created", id);
    return id;
  });
}

/** Un modèle de départ, à ajuster ensuite : « Fractionné » (15 min, 6 × 400 m, 10 min)… */
export async function createRunTemplateFromPreset(db: Queryable, kind: RunKind, actor: Actor): Promise<string> {
  return createRunTemplate(db, { kind, name: RUN_KINDS[kind], blocks: RUN_PRESETS[kind] }, actor);
}

export async function updateRunTemplate(
  db: Queryable,
  id: string,
  input: z.input<typeof runTemplateInputSchema>,
  actor: Actor,
): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "modèle introuvable");
  const data = runTemplateInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE sport_run_templates SET kind = $2, name = $3, blocks = $4, notes = $5 WHERE id = $1 AND archived_at IS NULL`,
      [id, data.kind, data.name, JSON.stringify(data.blocks), data.notes],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "modèle introuvable");
    await changed(client, actor, "updated", id);
  });
}

/** Retire un modèle : les séances faites gardent leur instantané, les séances prévues gardent leur rendez-vous. */
export async function archiveRunTemplate(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "modèle introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE sport_run_templates SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "modèle introuvable");
    await changed(client, actor, "archived", id);
  });
}
