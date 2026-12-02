import { z } from "zod";
import type { Queryable } from "../../lib/db";
import { daysBetween, localDate } from "../../lib/time";
import { appLabel, type Priority } from "./requests";

/**
 * Lecture du méga hub (écran /hub, cockpit, briefings) : une seule liste de
 * toutes les tâches et demandes des applications, triable par urgence ou par
 * application, avec « ouvrir dans l'app » ; les indicateurs de chaque app ;
 * l'activité GitHub.
 */
export const HUB_VIEWS = ["tout", "taches", "demandes"] as const;
export type HubView = (typeof HUB_VIEWS)[number];

const PRIORITY_WEIGHT: Record<Priority, number> = { low: 1, normal: 2, high: 3.5, urgent: 5 };

/**
 * Urgence d'une entrée du hub (même idée que l'urgence des tâches, lot 1) :
 * priorité × proximité de l'échéance ; une demande nouvelle pèse un peu plus.
 */
export function hubUrgency(
  entry: { priority: Priority; dueOn: string | null; kind: "task" | "request"; status: string },
  today = localDate(),
): number {
  let factor = 1;
  if (entry.dueOn) {
    const days = daysBetween(today, entry.dueOn);
    factor = days < 0 ? 3 : days === 0 ? 2.5 : days <= 3 ? 2 : days <= 7 ? 1.5 : 1;
  }
  if (entry.kind === "request" && entry.status === "new") factor *= 1.5;
  return Math.round(PRIORITY_WEIGHT[entry.priority] * factor * 10) / 10;
}

export type HubEntry = {
  itemId: string;
  kind: "task" | "request";
  title: string;
  summary: string | null;
  app: string;
  appLabel: string;
  connectorId: string | null;
  status: string;
  priority: Priority;
  dueOn: string | null;
  url: string | null;
  assignee: string | null;
  group: string | null;
  requester: string | null;
  origin: "app" | "mail" | null;
  closeRequested: boolean;
  /** Tâche que SYLAS peut fermer dans son application (capacité close_task, connecteur allumé). */
  canClose: boolean;
  updatedAt: Date;
  urgency: number;
};

export const hubQuerySchema = z.object({
  view: z.enum(HUB_VIEWS).default("tout"),
  app: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .optional(),
  sort: z.enum(["urgence", "app"]).default("urgence"),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export async function listHubEntries(db: Queryable, query: z.input<typeof hubQuerySchema> = {}, today = localDate()): Promise<HubEntry[]> {
  const q = hubQuerySchema.parse(query);
  const entries: HubEntry[] = [];
  if (q.view !== "demandes") {
    const tasks = await db.query<{
      item_id: string;
      title: string;
      summary: string | null;
      connector_id: string;
      app_id: string | null;
      app_label: string;
      status: string;
      priority: Priority;
      due_on: string | null;
      url: string | null;
      assignee: string | null;
      group_label: string | null;
      close_requested_at: Date | null;
      can_close: boolean;
      updated_at: Date;
    }>(
      `SELECT h.item_id, i.title, i.summary, h.connector_id, c.config->>'appId' AS app_id, c.label AS app_label, h.status, h.priority,
              h.due_on, h.url, h.assignee, h.group_label, h.close_requested_at, i.updated_at,
              (c.enabled AND coalesce(c.config->'capabilities' @> '["close_task"]'::jsonb, false)) AS can_close
         FROM hub_tasks h
         JOIN items i ON i.id = h.item_id
         JOIN connectors c ON c.id = h.connector_id
        WHERE h.status NOT IN ('done', 'cancelled') AND i.archived_at IS NULL
          AND ($1::text IS NULL OR c.config->>'appId' = $1)
        ORDER BY h.due_on NULLS LAST, i.updated_at DESC
        LIMIT $2`,
      [q.app ?? null, q.limit],
    );
    for (const row of tasks.rows) {
      entries.push({
        itemId: row.item_id,
        kind: "task",
        title: row.title,
        summary: row.summary,
        app: row.app_id ?? row.connector_id,
        appLabel: row.app_label,
        connectorId: row.connector_id,
        status: row.status,
        priority: row.priority,
        dueOn: row.due_on,
        url: row.url,
        assignee: row.assignee,
        group: row.group_label,
        requester: null,
        origin: null,
        closeRequested: Boolean(row.close_requested_at),
        canClose: row.can_close,
        updatedAt: row.updated_at,
        urgency: hubUrgency({ priority: row.priority, dueOn: row.due_on, kind: "task", status: row.status }, today),
      });
    }
  }
  if (q.view !== "taches") {
    const requests = await db.query<{
      item_id: string;
      title: string;
      summary: string | null;
      connector_id: string | null;
      connector_label: string | null;
      app: string;
      status: string;
      priority: Priority;
      url: string | null;
      requester_name: string | null;
      requester_email: string | null;
      origin: "app" | "mail";
      updated_at: Date;
    }>(
      `SELECT r.item_id, i.title, i.summary, r.connector_id, c.label AS connector_label, r.app, r.status, r.priority, r.url,
              r.requester_name, r.requester_email, r.origin, i.updated_at
         FROM hub_requests r
         JOIN items i ON i.id = r.item_id
         LEFT JOIN connectors c ON c.id = r.connector_id
        WHERE r.status <> 'closed' AND i.archived_at IS NULL
          AND ($1::text IS NULL OR r.app = $1)
        ORDER BY r.received_at DESC
        LIMIT $2`,
      [q.app ?? null, q.limit],
    );
    for (const row of requests.rows) {
      entries.push({
        itemId: row.item_id,
        kind: "request",
        title: row.title,
        summary: row.summary,
        app: row.app,
        appLabel: row.connector_label ?? appLabel(row.app),
        connectorId: row.connector_id,
        status: row.status,
        priority: row.priority,
        dueOn: null,
        url: row.url,
        assignee: null,
        group: null,
        requester: row.requester_name ?? row.requester_email,
        origin: row.origin,
        closeRequested: false,
        canClose: false,
        updatedAt: row.updated_at,
        urgency: hubUrgency({ priority: row.priority, dueOn: null, kind: "request", status: row.status }, today),
      });
    }
  }
  entries.sort((a, b) =>
    q.sort === "app"
      ? a.appLabel.localeCompare(b.appLabel, "fr") || b.urgency - a.urgency
      : b.urgency - a.urgency || b.updatedAt.getTime() - a.updatedAt.getTime(),
  );
  return entries.slice(0, q.limit);
}

export type HubMetric = {
  key: string;
  label: string;
  value: number;
  unit: string | null;
  period: string | null;
  trend: "up" | "down" | "flat" | null;
};

export type HubApp = {
  connectorId: string;
  appId: string;
  label: string;
  appUrl: string | null;
  contextId: string | null;
  enabled: boolean;
  status: string;
  lastSuccessAt: Date | null;
  lastError: string | null;
  capabilities: string[];
  openTasks: number;
  openRequests: number;
  metrics: HubMetric[];
};

/** Applications branchées au méga hub (Réglages › Méga hub, écran /hub, point hebdo). */
export async function listHubApps(db: Queryable): Promise<HubApp[]> {
  const apps = await db.query<{
    id: string;
    label: string;
    context_id: string | null;
    enabled: boolean;
    status: string;
    last_success_at: Date | null;
    last_error: string | null;
    config: { appId?: string; appUrl?: string | null; capabilities?: string[] };
    open_tasks: number;
    open_requests: number;
  }>(
    `SELECT c.id, c.label, c.context_id, c.enabled, c.status, c.last_success_at, c.last_error, c.config,
            (SELECT count(*) FROM hub_tasks h WHERE h.connector_id = c.id AND h.status NOT IN ('done', 'cancelled'))::int AS open_tasks,
            (SELECT count(*) FROM hub_requests r WHERE r.app = c.config->>'appId' AND r.status <> 'closed')::int AS open_requests
       FROM connectors c
      WHERE c.kind = 'sylas-contract'
      ORDER BY c.label`,
  );
  if (!apps.rows.length) return [];
  const metrics = await db.query<{
    connector_id: string;
    key: string;
    label: string;
    value: string;
    unit: string | null;
    period: string | null;
    trend: HubMetric["trend"];
  }>(
    `SELECT connector_id, key, label, value::text, unit, period, trend FROM hub_metrics
      WHERE connector_id = ANY($1::text[]) ORDER BY connector_id, position, key`,
    [apps.rows.map((a) => a.id)],
  );
  return apps.rows.map((row) => ({
    connectorId: row.id,
    appId: row.config.appId ?? row.id,
    label: row.label,
    appUrl: row.config.appUrl ?? null,
    contextId: row.context_id,
    enabled: row.enabled,
    status: row.status,
    lastSuccessAt: row.last_success_at,
    lastError: row.last_error,
    capabilities: row.config.capabilities ?? [],
    openTasks: row.open_tasks,
    openRequests: row.open_requests,
    metrics: metrics.rows
      .filter((m) => m.connector_id === row.id)
      // numeric arrive en texte (précision) : un indicateur reste un nombre affichable.
      .map((m) => ({ key: m.key, label: m.label, value: Number(m.value), unit: m.unit, period: m.period, trend: m.trend })),
  }));
}

export type GithubActivity = {
  repo: string;
  kind: "commit" | "pull_request" | "issue" | "release" | "workflow_failure";
  title: string;
  url: string;
  author: string | null;
  state: string | null;
  occurredAt: Date;
};

/** Activité GitHub récente, la plus récente d'abord. */
export async function listGithubActivity(db: Queryable, options: { limit?: number; repo?: string } = {}): Promise<GithubActivity[]> {
  const result = await db.query<{
    repo: string;
    kind: GithubActivity["kind"];
    title: string;
    url: string;
    author: string | null;
    state: string | null;
    occurred_at: Date;
  }>(
    `SELECT repo, kind, title, url, author, state, occurred_at FROM github_activity
      WHERE ($1::text IS NULL OR repo = $1)
      ORDER BY occurred_at DESC LIMIT $2`,
    [options.repo ?? null, Math.min(Math.max(options.limit ?? 30, 1), 200)],
  );
  return result.rows.map((r) => ({
    repo: r.repo,
    kind: r.kind,
    title: r.title,
    url: r.url,
    author: r.author,
    state: r.state,
    occurredAt: r.occurred_at,
  }));
}

export type HubCounts = { openTasks: number; urgentTasks: number; overdueTasks: number; openRequests: number; newRequests: number };

/** Compteurs du cockpit et du menu (tâches ouvertes, en retard, demandes nouvelles). */
export async function hubCounts(db: Queryable, today = localDate()): Promise<HubCounts> {
  const row = (
    await db.query<HubCounts>(
      `SELECT
         (SELECT count(*) FROM hub_tasks WHERE status NOT IN ('done', 'cancelled'))::int AS "openTasks",
         (SELECT count(*) FROM hub_tasks WHERE status NOT IN ('done', 'cancelled') AND priority = 'urgent')::int AS "urgentTasks",
         (SELECT count(*) FROM hub_tasks WHERE status NOT IN ('done', 'cancelled') AND due_on < $1::date)::int AS "overdueTasks",
         (SELECT count(*) FROM hub_requests WHERE status <> 'closed')::int AS "openRequests",
         (SELECT count(*) FROM hub_requests WHERE status = 'new')::int AS "newRequests"`,
      [today],
    )
  ).rows[0];
  return row ?? { openTasks: 0, urgentTasks: 0, overdueTasks: 0, openRequests: 0, newRequests: 0 };
}
