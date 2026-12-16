import type { PoolClient } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { upsertExternalItem } from "../../lib/items/items";
import { notify } from "../../lib/notifications/notifications";
import { localDate } from "../../lib/time";
import type { Metric, Request, Task } from "../../../packages/contrat-sylas/contrat";

/**
 * Rangement de ce qu'une application rapporte par le contrat SYLAS (méga hub,
 * ADR 0021), dans la transaction de la synchronisation de son connecteur.
 * Tâches et demandes sont des éléments (app_task, app_request), retrouvés par
 * (connecteur, identifiant dans l'application) : une synchronisation rejouée
 * ne crée aucun doublon.
 */
export type AppContext = { connectorId: string; appId: string; appName: string; contextId: string | null; actor: Actor };

export async function upsertHubTask(client: PoolClient, app: AppContext, task: Task): Promise<"created" | "updated" | "unchanged"> {
  const { item, outcome } = await upsertExternalItem(
    client,
    {
      kind: "app_task",
      title: task.title,
      contextId: app.contextId,
      source: app.connectorId,
      externalId: task.id,
      occurredAt: new Date(task.updatedAt),
    },
    app.actor,
  );
  const closed = task.status === "done" || task.status === "cancelled";
  const result = await client.query(
    `INSERT INTO hub_tasks (item_id, connector_id, remote_id, status, priority, due_on, url, assignee, group_label, remote_updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (item_id) DO UPDATE SET status = EXCLUDED.status, priority = EXCLUDED.priority, due_on = EXCLUDED.due_on, url = EXCLUDED.url,
       assignee = EXCLUDED.assignee, group_label = EXCLUDED.group_label, remote_updated_at = EXCLUDED.remote_updated_at,
       close_requested_at = CASE WHEN $11 THEN NULL ELSE hub_tasks.close_requested_at END
     WHERE (hub_tasks.status, hub_tasks.priority, hub_tasks.due_on, hub_tasks.url, hub_tasks.assignee, hub_tasks.group_label)
           IS DISTINCT FROM (EXCLUDED.status, EXCLUDED.priority, EXCLUDED.due_on, EXCLUDED.url, EXCLUDED.assignee, EXCLUDED.group_label)`,
    [
      item.id,
      app.connectorId,
      task.id,
      task.status,
      task.priority,
      task.dueOn,
      task.url,
      task.assignee,
      task.group,
      new Date(task.updatedAt),
      closed,
    ],
  );
  if (outcome !== "unchanged") return outcome;
  return result.rowCount ? "updated" : "unchanged";
}

export async function upsertHubRequest(
  client: PoolClient,
  app: AppContext,
  request: Request,
): Promise<"created" | "updated" | "unchanged"> {
  const { item, outcome } = await upsertExternalItem(
    client,
    {
      kind: "app_request",
      title: request.subject,
      summary: request.summary,
      contextId: app.contextId,
      source: app.connectorId,
      externalId: request.id,
      occurredAt: new Date(request.receivedAt),
    },
    app.actor,
  );
  const result = await client.query(
    `INSERT INTO hub_requests (item_id, origin, connector_id, remote_id, app, status, priority, requester_name, requester_email, received_at, url,
       remote_updated_at)
     VALUES ($1, 'app', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (item_id) DO UPDATE SET status = EXCLUDED.status, priority = EXCLUDED.priority, requester_name = EXCLUDED.requester_name,
       requester_email = EXCLUDED.requester_email, url = EXCLUDED.url, remote_updated_at = EXCLUDED.remote_updated_at
     WHERE (hub_requests.status, hub_requests.priority, hub_requests.url) IS DISTINCT FROM (EXCLUDED.status, EXCLUDED.priority, EXCLUDED.url)`,
    [
      item.id,
      app.connectorId,
      request.id,
      app.appId,
      request.status,
      request.priority,
      request.requester.name,
      request.requester.email,
      new Date(request.receivedAt),
      request.url,
      new Date(request.updatedAt),
    ],
  );
  if (outcome === "created") {
    await emitEvent(client, {
      type: "hub.request_received",
      actor: app.actor,
      itemId: item.id,
      payload: { app: app.appId, origin: "app" },
    });
    if (request.status !== "closed") {
      await notify(client, {
        level: request.priority === "urgent" ? "warning" : "info",
        title: `Nouvelle demande d'un utilisateur de ${app.appName}`,
        href: "/hub?vue=demandes",
        itemId: item.id,
        source: app.actor,
      });
    }
    return "created";
  }
  if (outcome !== "unchanged") return outcome;
  return result.rowCount ? "updated" : "unchanged";
}

/** Remplace les indicateurs de l'application (ceux qui ont disparu sont retirés). */
export async function replaceMetrics(client: PoolClient, connectorId: string, metrics: Metric[]): Promise<void> {
  await client.query(`DELETE FROM hub_metrics WHERE connector_id = $1 AND NOT (key = ANY($2::text[]))`, [
    connectorId,
    metrics.map((m) => m.key),
  ]);
  for (const [position, metric] of metrics.entries()) {
    await client.query(
      `INSERT INTO hub_metrics (connector_id, key, label, value, unit, period, trend, position, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (connector_id, key) DO UPDATE SET label = EXCLUDED.label, value = EXCLUDED.value, unit = EXCLUDED.unit,
         period = EXCLUDED.period, trend = EXCLUDED.trend, position = EXCLUDED.position, updated_at = now()`,
      [connectorId, metric.key, metric.label, metric.value, metric.unit, metric.period, metric.trend, position],
    );
    // L'historique : la dernière valeur du jour (lot 14B, fenêtres des projets).
    await client.query(
      `INSERT INTO hub_metric_snapshots (connector_id, key, day, value) VALUES ($1, $2, $3, $4)
       ON CONFLICT (connector_id, key, day) DO UPDATE SET value = EXCLUDED.value`,
      [connectorId, metric.key, localDate(), metric.value],
    );
  }
}
