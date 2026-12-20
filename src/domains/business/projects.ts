import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { listOccurrences } from "../calendar/events";
import { listTasks, type Task } from "../tasks/tasks";
import { GITHUB_REPO_PATTERN } from "./app-activity-rules";
import { PROJECT_STATUSES, type ProjectStatus } from "./project-arrange";

export * from "./project-arrange";

/**
 * La vue de pilotage des projets (plan unique 28). Un projet est une CASQUETTE professionnelle
 * (Tigerstorm, Prêt, Parasport Manager…, `lib/contexts/projects.ts`) ; à ne pas confondre avec un
 * « projet » de tâches (une liste dans Tâches › Projets, rangée sous une casquette).
 *
 * Ce module ajoute à la carte d'un projet ce qui sert à le piloter : son statut (actif, en attente,
 * archivé) et son étoile, la prochaine action, le prochain rendez-vous, qui on attend, et combien de
 * mails, documents et contacts lui sont rattachés. Tout se lit en un nombre FIXE de requêtes, quel que
 * soit le nombre de projets (`projectPilotage` : quatre).
 */

export const projectSettingsInput = z
  .strictObject({
    contextId: z.string().trim().min(1).max(60),
    status: z.enum(PROJECT_STATUSES).optional(),
    favorite: z.boolean().optional(),
    // Plan unique 31 : la description, écrite par Alex ; vide, elle s'efface.
    description: z
      .string()
      .trim()
      .max(160)
      .transform((v) => v || null)
      .nullable()
      .optional(),
    // Plan unique 33 : le dépôt GitHub du projet (« propriétaire/nom ») ; vide, il se retire.
    githubRepo: z
      .string()
      .trim()
      .max(140)
      .transform((v) => v || null)
      .refine((v) => v === null || GITHUB_REPO_PATTERN.test(v), "Dépôt attendu sous la forme propriétaire/nom.")
      .nullable()
      .optional(),
  })
  .refine(
    (v) => v.status !== undefined || v.favorite !== undefined || v.description !== undefined || v.githubRepo !== undefined,
    "Rien à changer.",
  );

/** Change le statut ou l'étoile d'un projet. La casquette elle-même (agenda, mails, tâches) ne bouge pas. */
export async function setProjectSettings(db: Queryable, raw: z.input<typeof projectSettingsInput>, actor: Actor) {
  // Relu ici aussi : un appel direct du cœur (worker, test) passe par les mêmes règles qu'une action.
  const input = projectSettingsInput.parse(raw);
  return withTransaction(db, async (client) => {
    const context = (
      await client.query<{ id: string; parent_id: string | null }>(`SELECT id, parent_id FROM contexts WHERE id = $1`, [input.contextId])
    ).rows[0];
    if (!context || !isProjectContext(context)) throw new AppError("NOT_FOUND", "Ce projet n'existe pas.");
    const row = (
      await client.query<{ status: ProjectStatus; favorite: boolean; description: string | null }>(
        `INSERT INTO project_settings (context_id, status, favorite, description, github_repo)
         VALUES ($1, coalesce($2, 'active'), coalesce($3, false), CASE WHEN $4 THEN $5 END, CASE WHEN $6 THEN $7 END)
         ON CONFLICT (context_id) DO UPDATE
           SET status = coalesce($2, project_settings.status), favorite = coalesce($3, project_settings.favorite),
               description = CASE WHEN $4 THEN $5 ELSE project_settings.description END,
               github_repo = CASE WHEN $6 THEN $7 ELSE project_settings.github_repo END
         RETURNING status, favorite, description`,
        [
          input.contextId,
          input.status ?? null,
          input.favorite ?? null,
          input.description !== undefined,
          input.description ?? null,
          input.githubRepo !== undefined,
          input.githubRepo ?? null,
        ],
      )
    ).rows[0]!;
    // La description n'entre pas dans l'événement : seulement le fait qu'il y en a une.
    await emitEvent(client, {
      type: "project.settings_changed",
      actor,
      payload: { status: row.status, favorite: row.favorite, described: row.description !== null },
    });
    return row;
  });
}

/**
 * Plan unique 29 : Alex vient d'ouvrir la fenêtre du projet. La carte résumera ce qui a changé depuis.
 * Une ouverture dans les cinq minutes qui suivent la précédente ne compte pas : rouvrir la fenêtre pour
 * une deuxième chose n'efface pas le résumé, et le journal des événements ne se remplit pas d'allers-retours.
 * Rend `true` si la visite a été notée.
 */
export async function markProjectSeen(db: Queryable, contextId: string, actor: Actor, now = new Date()): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const context = (
      await client.query<{ id: string; parent_id: string | null }>(`SELECT id, parent_id FROM contexts WHERE id = $1`, [contextId])
    ).rows[0];
    if (!context || !isProjectContext(context)) throw new AppError("NOT_FOUND", "Ce projet n'existe pas.");
    const updated = await client.query(
      `INSERT INTO project_settings (context_id, seen_at) VALUES ($1, $2)
       ON CONFLICT (context_id) DO UPDATE SET seen_at = EXCLUDED.seen_at
        WHERE project_settings.seen_at IS NULL OR project_settings.seen_at < $2::timestamptz - interval '5 minutes'`,
      [contextId, now],
    );
    if (!updated.rowCount) return false;
    await emitEvent(client, { type: "project.seen", actor, payload: {} });
    return true;
  });
}

/** Statut, étoile et description d'un projet ; sans ligne, il est actif, pas favori, sans description. */
export async function getProjectSettings(
  db: Queryable,
  contextId: string,
): Promise<{ status: ProjectStatus; favorite: boolean; description: string | null; githubRepo: string | null }> {
  const row = (
    await db.query<{ status: ProjectStatus; favorite: boolean; description: string | null; github_repo: string | null }>(
      `SELECT status, favorite, description, github_repo FROM project_settings WHERE context_id = $1`,
      [contextId],
    )
  ).rows[0];
  return row
    ? { status: row.status, favorite: row.favorite, description: row.description, githubRepo: row.github_repo }
    : { status: "active", favorite: false, description: null, githubRepo: null };
}

export type ProjectPilotage = {
  status: ProjectStatus;
  favorite: boolean;
  nextEvent: { eventId: string; title: string; start: Date } | null;
  /** Mails encore à traiter, documents et personnes du carnet rangés sous la casquette. */
  counts: { mails: number; documents: number; contacts: number };
  /** Dernière modification d'un élément de la casquette (tâche, mail, note, document…) : le tri « activité ». */
  lastActivity: Date | null;
  /** Qui on attend (tâches « en attente » qui nomment quelqu'un). */
  waiting: Waiting | null;
  /**
   * Plan unique 29 : la dernière ouverture du projet, et ce qui est arrivé depuis (mails reçus, tâches
   * ajoutées, tâches faites). Null tant que le projet n'a jamais été ouvert.
   */
  sinceVisit: { seenAt: Date; mails: number; newTasks: number; doneTasks: number } | null;
};

/** Combien de jours devant soi on cherche le prochain rendez-vous d'un projet. */
export const NEXT_EVENT_DAYS = 90;

const EMPTY: ProjectPilotage = {
  status: "active",
  favorite: false,
  nextEvent: null,
  counts: { mails: 0, documents: 0, contacts: 0 },
  lastActivity: null,
  waiting: null,
  sinceVisit: null,
};

export async function projectPilotage(db: Queryable, contextIds: readonly string[], now: Date): Promise<Map<string, ProjectPilotage>> {
  const out = new Map(contextIds.map((id) => [id, { ...EMPTY, counts: { ...EMPTY.counts } }]));
  if (!contextIds.length) return out;
  const [settings, counts, events, waiting] = await Promise.all([
    db.query<{ context_id: string; status: ProjectStatus; favorite: boolean; seen_at: Date | null }>(
      `SELECT context_id, status, favorite, seen_at FROM project_settings WHERE context_id = ANY($1::text[])`,
      [contextIds],
    ),
    // Depuis la dernière visite : un mail compte à son arrivée dans SYLAS, une tâche à sa création et
    // à sa fin. Une tâche faite peut être archivée ensuite : elle compte quand même.
    db.query<{
      context_id: string;
      mails: number;
      documents: number;
      contacts: number;
      last_activity: Date | null;
      new_mails: number;
      new_tasks: number;
      done_tasks: number;
    }>(
      `SELECT i.context_id,
              count(*) FILTER (WHERE i.archived_at IS NULL AND i.kind = 'mail' AND m.folder = 'inbox' AND m.handled_at IS NULL)::int AS mails,
              count(*) FILTER (WHERE i.archived_at IS NULL AND i.kind = 'document')::int AS documents,
              count(*) FILTER (WHERE i.archived_at IS NULL AND i.kind = 'person')::int AS contacts,
              max(i.updated_at) FILTER (WHERE i.archived_at IS NULL) AS last_activity,
              count(*) FILTER (WHERE i.kind = 'mail' AND i.created_at > ps.seen_at)::int AS new_mails,
              count(*) FILTER (WHERE i.kind = 'task' AND i.created_at > ps.seen_at)::int AS new_tasks,
              count(*) FILTER (WHERE i.kind = 'task' AND t.status = 'done' AND t.completed_at > ps.seen_at)::int AS done_tasks
         FROM items i
         LEFT JOIN mail_messages m ON m.item_id = i.id
         LEFT JOIN tasks t ON t.item_id = i.id
         LEFT JOIN project_settings ps ON ps.context_id = i.context_id
        WHERE i.context_id = ANY($1::text[]) AND (i.archived_at IS NULL OR (ps.seen_at IS NOT NULL AND i.updated_at > ps.seen_at))
        GROUP BY i.context_id`,
      [contextIds],
    ),
    listOccurrences(db, now, new Date(now.getTime() + NEXT_EVENT_DAYS * 86_400_000)),
    listTasks(db, { view: "en-attente", limit: 500 }),
  ]);
  for (const [id, p] of out) p.waiting = waitingOf(waiting, id);
  for (const s of settings.rows) {
    Object.assign(out.get(s.context_id)!, {
      status: s.status,
      favorite: s.favorite,
      sinceVisit: s.seen_at ? { seenAt: s.seen_at, mails: 0, newTasks: 0, doneTasks: 0 } : null,
    });
  }
  for (const c of counts.rows) {
    const p = out.get(c.context_id)!;
    p.counts = { mails: c.mails, documents: c.documents, contacts: c.contacts };
    p.lastActivity = c.last_activity;
    if (p.sinceVisit) Object.assign(p.sinceVisit, { mails: c.new_mails, newTasks: c.new_tasks, doneTasks: c.done_tasks });
  }
  // listOccurrences rend les occurrences dans l'ordre : la première d'une casquette est la prochaine.
  for (const o of events) {
    if (!o.contextId || o.status === "cancelled" || o.start < now) continue;
    const p = out.get(o.contextId);
    if (p && !p.nextEvent) p.nextEvent = { eventId: o.eventId, title: o.title, start: o.start };
  }
  return out;
}

export type NextAction = { taskId: string; title: string; dueOn: string | null };
export type Waiting = { taskId: string; who: string; title: string; others: number };

/**
 * La prochaine action d'un projet : sa tâche ouverte (pas « en attente ») la plus pressée —
 * échéance la plus proche, puis importance, puis titre. Une tâche sans échéance passe après.
 */
export function nextActionOf(tasks: readonly Task[], contextId: string): NextAction | null {
  // « Un jour peut-être » n'est pas une prochaine action ; « en attente » se dit à part (qui on attend).
  const open = tasks.filter((t) => t.contextId === contextId && ["inbox", "todo", "in_progress"].includes(t.status));
  open.sort(
    (a, b) =>
      (a.dueOn ?? "9999-12-31").localeCompare(b.dueOn ?? "9999-12-31") || b.importance - a.importance || a.title.localeCompare(b.title),
  );
  const t = open[0];
  return t ? { taskId: t.id, title: t.title, dueOn: t.dueOn } : null;
}

/** Qui on attend : la tâche « en attente » la plus ancienne qui nomme quelqu'un, et combien d'autres. */
export function waitingOf(tasks: readonly Task[], contextId: string): Waiting | null {
  const waiting = tasks.filter((t) => t.contextId === contextId && t.status === "waiting" && t.waitingFor);
  waiting.sort((a, b) => (a.dueOn ?? "9999-12-31").localeCompare(b.dueOn ?? "9999-12-31") || a.title.localeCompare(b.title));
  const t = waiting[0];
  return t ? { taskId: t.id, who: t.waitingFor!, title: t.title, others: waiting.length - 1 } : null;
}

/** Pour un test : les casquettes qui sont des projets, à lire avec `projectPilotage`. */
export async function projectContextIds(db: Queryable): Promise<string[]> {
  return (await listContexts(db)).filter(isProjectContext).map((c) => c.id);
}
