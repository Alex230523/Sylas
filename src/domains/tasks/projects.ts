import { z } from "zod";
import { AppError } from "../../lib/errors";
import { foreignKeyConstraint, withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";

/**
 * Projets : un regroupement de tâches (« Subside 2027 », « Chariot de
 * transport Volte »). Comme une tâche, un projet est un élément (kind
 * `project`) ; son titre, ses notes et son contexte sont dans `items`.
 */
export const PROJECT_STATUSES = ["active", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = { active: "Actif", paused: "En pause", done: "Terminé" };

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const projectInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(5000).nullish(),
  contextId: slug.nullish(),
  parentProjectId: z.uuid().nullish(),
  status: z.enum(PROJECT_STATUSES).default("active"),
  source: z
    .string()
    .regex(/^[a-z0-9][a-z0-9:_-]*$/)
    .default("sylas"),
  externalId: z.string().min(1).max(500).nullish(),
  // Plan unique 21 : un projet qui est un dossier (subside, demande) a une date de dépôt et un montant demandé.
  filingOn: z.iso.date().nullish(),
  requestedEur: z.number().min(0).max(100_000_000).multipleOf(0.01).nullish(),
});

export const projectPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    contextId: slug.nullable().optional(),
    parentProjectId: z.uuid().nullable().optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
    filingOn: z.iso.date().nullable().optional(),
    requestedEur: z.number().min(0).max(100_000_000).multipleOf(0.01).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export type Project = {
  id: string;
  title: string;
  notes: string | null;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  parentProjectId: string | null;
  parentTitle: string | null;
  status: ProjectStatus;
  /** Date de dépôt du dossier (AAAA-MM-JJ), quand le projet en est un. */
  filingOn: string | null;
  /** Montant demandé, en euros. */
  requestedEur: number | null;
  openTasks: number;
  doneTasks: number;
  createdAt: Date;
  updatedAt: Date;
};

const SELECT_PROJECT = `
  SELECT i.id, i.title, i.summary AS notes, i.context_id, c.label AS context_label, c.color AS context_color,
         p.parent_project_id, parent.title AS parent_title, p.status, p.filing_on::text AS filing_on,
         p.requested_eur::text AS requested_eur, i.created_at, i.updated_at,
         (SELECT count(*) FROM tasks t JOIN items ti ON ti.id = t.item_id
           WHERE t.project_id = p.item_id AND ti.archived_at IS NULL AND t.parent_task_id IS NULL
             AND t.status NOT IN ('done', 'cancelled'))::int AS open_tasks,
         (SELECT count(*) FROM tasks t JOIN items ti ON ti.id = t.item_id
           WHERE t.project_id = p.item_id AND ti.archived_at IS NULL AND t.parent_task_id IS NULL
             AND t.status IN ('done', 'cancelled'))::int AS done_tasks
    FROM projects p
    JOIN items i ON i.id = p.item_id
    LEFT JOIN contexts c ON c.id = i.context_id
    LEFT JOIN items parent ON parent.id = p.parent_project_id`;

type ProjectRecord = {
  id: string;
  title: string;
  notes: string | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  parent_project_id: string | null;
  parent_title: string | null;
  status: ProjectStatus;
  filing_on: string | null;
  requested_eur: string | null;
  open_tasks: number;
  done_tasks: number;
  created_at: Date;
  updated_at: Date;
};

function toProject(r: ProjectRecord): Project {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    parentProjectId: r.parent_project_id,
    parentTitle: r.parent_title,
    status: r.status,
    filingOn: r.filing_on,
    requestedEur: r.requested_eur === null ? null : Number(r.requested_eur),
    openTasks: r.open_tasks,
    doneTasks: r.done_tasks,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function guard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const constraint = foreignKeyConstraint(error);
    if (constraint === "projects_parent_project_id_fkey") throw new AppError("INVALID_INPUT", "projet parent introuvable");
    if (constraint) throw new AppError("INVALID_INPUT", "contexte introuvable");
    throw error;
  }
}

export async function getProject(db: Queryable, id: string): Promise<Project | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<ProjectRecord>(`${SELECT_PROJECT} WHERE p.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toProject(row) : undefined;
}

/** Projets non archivés, sous-projets rangés juste après leur parent. */
export async function listProjects(db: Queryable, options: { includeDone?: boolean } = {}): Promise<Project[]> {
  const rows = await db.query<ProjectRecord>(
    `${SELECT_PROJECT}
      WHERE i.archived_at IS NULL AND ($1 OR p.status <> 'done')
      ORDER BY coalesce(parent.title, i.title), p.parent_project_id NULLS FIRST, p.position, i.title`,
    [options.includeDone ?? false],
  );
  return rows.rows.map(toProject);
}

export async function createProject(db: Queryable, input: z.input<typeof projectInputSchema>, actor: Actor): Promise<Project> {
  const data = projectInputSchema.parse(input);
  return guard(() =>
    withTransaction(db, async (client) => {
      if (data.parentProjectId) {
        const parent = (
          await client.query<{ parent_project_id: string | null }>(`SELECT parent_project_id FROM projects WHERE item_id = $1`, [
            data.parentProjectId,
          ])
        ).rows[0];
        if (!parent) throw new AppError("INVALID_INPUT", "projet parent introuvable");
        if (parent.parent_project_id) throw new AppError("INVALID_INPUT", "un sous-projet ne peut pas avoir de sous-projet");
      }
      const item = await createItem(
        client,
        {
          kind: "project",
          title: data.title,
          summary: data.notes ?? null,
          contextId: data.contextId ?? null,
          source: data.source,
          externalId: data.externalId ?? null,
        },
        actor,
      );
      await client.query(
        `INSERT INTO projects (item_id, parent_project_id, status, completed_at, filing_on, requested_eur)
         VALUES ($1, $2, $3, CASE WHEN $3 = 'done' THEN now() END, $4, $5)`,
        [item.id, data.parentProjectId ?? null, data.status, data.filingOn ?? null, data.requestedEur ?? null],
      );
      return (await getProject(client, item.id))!;
    }),
  );
}

export async function updateProject(db: Queryable, id: string, patch: z.input<typeof projectPatchSchema>, actor: Actor): Promise<Project> {
  const data = projectPatchSchema.parse(patch);
  return guard(() =>
    withTransaction(db, async (client) => {
      const current = (
        await client.query<{ status: ProjectStatus; parent_project_id: string | null }>(
          `SELECT p.status, p.parent_project_id FROM projects p JOIN items i ON i.id = p.item_id
            WHERE p.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF p`,
          [id],
        )
      ).rows[0];
      if (!current) throw new AppError("NOT_FOUND");
      const fields = await updateItem(client, id, { title: data.title, summary: data.notes, contextId: data.contextId }, actor, {
        emit: false,
      });
      if (data.parentProjectId !== undefined && data.parentProjectId !== current.parent_project_id) {
        if (data.parentProjectId === id) throw new AppError("INVALID_INPUT", "un projet ne peut pas être son propre parent");
        await client.query(`UPDATE projects SET parent_project_id = $2 WHERE item_id = $1`, [id, data.parentProjectId]);
        fields.push("parentProjectId");
      }
      if (data.status && data.status !== current.status) {
        await client.query(`UPDATE projects SET status = $2, completed_at = CASE WHEN $2 = 'done' THEN now() END WHERE item_id = $1`, [
          id,
          data.status,
        ]);
        fields.push("status");
      }
      for (const [key, column] of [
        ["filingOn", "filing_on"],
        ["requestedEur", "requested_eur"],
      ] as const) {
        if (data[key] === undefined) continue;
        const changed = await client.query(`UPDATE projects SET ${column} = $2 WHERE item_id = $1 AND ${column} IS DISTINCT FROM $2`, [
          id,
          data[key],
        ]);
        if (changed.rowCount) fields.push(key);
      }
      if (fields.length) {
        await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
        await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
      }
      return (await getProject(client, id))!;
    }),
  );
}

/** Archive un projet ; ses tâches restent (sans projet visible) et peuvent être rangées ailleurs. */
export async function archiveProject(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const exists = await client.query(`SELECT 1 FROM projects WHERE item_id = $1`, [id]);
    if (!exists.rowCount) throw new AppError("NOT_FOUND");
    await archiveItem(client, id, actor);
  });
}
