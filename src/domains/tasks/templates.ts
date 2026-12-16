import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import { addDays, localDate } from "../../lib/time";
import { createTask } from "./tasks";
import { templateMatches } from "./template-match";

/**
 * Modèles de préparation et de suivi (« Match Tigerstorm » : J-3 transport,
 * J-1 matériel, J+1 compte rendu).
 *
 * Ce fichier gère les modèles et sait les APPLIQUER à un événement décrit
 * simplement (titre, contexte, début) : il ne lit jamais les tables de
 * l'agenda. C'est l'automatisation src/automations/event-preparation.ts qui
 * lui présente les événements à venir.
 */
export type TemplateStep = { id: string; title: string; offsetDays: number; importance: number; position: number };
export type TaskTemplate = {
  id: string;
  name: string;
  keywords: string[];
  contextId: string | null;
  enabled: boolean;
  steps: TemplateStep[];
};

const stepSchema = z.object({
  title: z.string().trim().min(1).max(200),
  offsetDays: z.number().int().min(-60).max(60),
  importance: z.number().int().min(1).max(4).default(2),
});

export const templateInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    keywords: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    contextId: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .nullish(),
    enabled: z.boolean().default(true),
    steps: z.array(stepSchema).min(1).max(20),
  })
  .refine((t) => t.keywords.length > 0 || t.contextId, "indique au moins un mot-clé ou un contexte");

export async function listTemplates(db: Queryable): Promise<TaskTemplate[]> {
  const templates = await db.query<{
    id: string;
    name: string;
    match_keywords: string[];
    match_context_id: string | null;
    enabled: boolean;
  }>(`SELECT id, name, match_keywords, match_context_id, enabled FROM task_templates ORDER BY name`);
  const steps = await db.query<{
    id: string;
    template_id: string;
    title: string;
    offset_days: number;
    importance: number;
    position: number;
  }>(`SELECT id, template_id, title, offset_days, importance, position FROM task_template_steps ORDER BY offset_days, position`);
  return templates.rows.map((t) => ({
    id: t.id,
    name: t.name,
    keywords: t.match_keywords,
    contextId: t.match_context_id,
    enabled: t.enabled,
    steps: steps.rows
      .filter((s) => s.template_id === t.id)
      .map((s) => ({ id: s.id, title: s.title, offsetDays: s.offset_days, importance: s.importance, position: s.position })),
  }));
}

/** Crée (`id` absent) ou remplace un modèle et toutes ses étapes. */
export async function saveTemplate(
  db: Queryable,
  id: string | null,
  input: z.input<typeof templateInputSchema>,
  actor: Actor,
): Promise<TaskTemplate> {
  const data = templateInputSchema.parse(input);
  const templateId = await withTransaction(db, async (client) => {
    let saved: string | undefined;
    if (id) {
      saved = (
        await client.query<{ id: string }>(
          `UPDATE task_templates SET name = $2, match_keywords = $3, match_context_id = $4, enabled = $5 WHERE id = $1 RETURNING id`,
          [id, data.name, data.keywords, data.contextId ?? null, data.enabled],
        )
      ).rows[0]?.id;
      if (!saved) throw new AppError("NOT_FOUND");
      await client.query(`DELETE FROM task_template_steps WHERE template_id = $1`, [saved]);
    } else {
      saved = (
        await client.query<{ id: string }>(
          `INSERT INTO task_templates (name, match_keywords, match_context_id, enabled) VALUES ($1, $2, $3, $4) RETURNING id`,
          [data.name, data.keywords, data.contextId ?? null, data.enabled],
        )
      ).rows[0]!.id;
    }
    for (const [index, step] of data.steps.entries()) {
      await client.query(
        `INSERT INTO task_template_steps (template_id, title, offset_days, importance, position) VALUES ($1, $2, $3, $4, $5)`,
        [saved, step.title, step.offsetDays, step.importance, (index + 1) * 10],
      );
    }
    await emitEvent(client, { type: "task_template.changed", actor, payload: { templateId: saved, action: id ? "updated" : "created" } });
    return saved;
  });
  return (await listTemplates(db)).find((t) => t.id === templateId)!;
}

export async function setTemplateEnabled(db: Queryable, id: string, enabled: boolean, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE task_templates SET enabled = $2 WHERE id = $1`, [id, enabled]);
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, {
      type: "task_template.changed",
      actor,
      payload: { templateId: id, action: enabled ? "enabled" : "disabled" },
    });
  });
}

export async function deleteTemplate(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`DELETE FROM task_templates WHERE id = $1`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "task_template.changed", actor, payload: { templateId: id, action: "deleted" } });
  });
}

/** Ce que l'automatisation sait d'une occurrence d'événement. */
export type EventOccurrence = {
  eventItemId: string;
  title: string;
  contextId: string | null;
  startsAt: Date;
  cancelled: boolean;
};

/**
 * Applique les modèles correspondants à une occurrence d'événement, une seule
 * fois par (modèle, événement, début) même si le worker repasse. Chaque tâche
 * créée est liée à l'événement : « Prépare » (avant ou le jour même) ou
 * « Fait suite à » (après). Retourne le nombre de tâches créées.
 */
export async function applyTemplates(
  db: Queryable,
  occurrence: EventOccurrence,
  actor: Actor,
  templates?: TaskTemplate[],
): Promise<number> {
  const candidates = (templates ?? (await listTemplates(db))).filter((t) =>
    templateMatches(
      { keywords: t.keywords, contextId: t.contextId, enabled: t.enabled },
      { title: occurrence.title, contextId: occurrence.contextId, cancelled: occurrence.cancelled },
    ),
  );
  let created = 0;
  for (const template of candidates) {
    created += await withTransaction(db, async (client) => {
      const claimed = await client.query(
        `INSERT INTO task_template_applications (template_id, event_item_id, occurrence_start) VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [template.id, occurrence.eventItemId, occurrence.startsAt],
      );
      if (!claimed.rowCount) return 0;
      const eventDay = localDate(occurrence.startsAt);
      for (const step of template.steps) {
        const task = await createTask(
          client,
          {
            title: `${step.title} · ${occurrence.title}`.slice(0, 500),
            contextId: occurrence.contextId ?? template.contextId,
            importance: step.importance,
            dueOn: addDays(eventDay, step.offsetDays),
            status: "todo",
          },
          actor,
        );
        await linkItems(
          client,
          { fromItemId: task.id, toItemId: occurrence.eventItemId, relation: step.offsetDays <= 0 ? "prepares" : "follows_up" },
          actor,
        );
      }
      await client.query(
        `UPDATE task_template_applications SET tasks_created = $4 WHERE template_id = $1 AND event_item_id = $2 AND occurrence_start = $3`,
        [template.id, occurrence.eventItemId, occurrence.startsAt, template.steps.length],
      );
      await emitEvent(client, {
        type: "automation.template_applied",
        actor,
        itemId: occurrence.eventItemId,
        payload: { templateId: template.id, tasksCreated: template.steps.length },
      });
      return template.steps.length;
    });
  }
  return created;
}
