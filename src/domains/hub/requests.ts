import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { notify } from "../../lib/notifications/notifications";

/**
 * Demandes des utilisateurs des apps (méga hub) : celles que le tri IA repère
 * dans un mail (« Demandes utilisateurs → tickets »). Celles qui viennent
 * directement d'une app par le contrat SYLAS sont rangées par sync.ts.
 */
export const HUB_APPS: Record<string, { label: string; contextId: string | null }> = {
  pret: { label: "Prêt", contextId: "pret" },
  volte: { label: "Volte", contextId: "volte" },
  "powerchair-manager": { label: "Parasport Manager", contextId: "powerchair-manager" },
};

export function appLabel(app: string): string {
  return HUB_APPS[app]?.label ?? app;
}

export type Priority = "low" | "normal" | "high" | "urgent";

export const PRIORITY_LABELS: Record<Priority, string> = { low: "basse", normal: "normale", high: "haute", urgent: "urgente" };

/** Source des éléments « demande » créés depuis un mail : un mail ne donne qu'une demande. */
const MAIL_REQUEST_SOURCE = "tri-mail";

/**
 * Crée la demande (élément app_request + hub_requests) issue d'un mail, liée
 * au mail (« Créé depuis »), une seule fois par mail. Retourne `null` si elle existait.
 */
export async function recordMailRequest(
  client: PoolClient,
  input: {
    mailItemId: string;
    app: string;
    priority: Priority;
    title: string;
    summary: string | null;
    requesterName: string | null;
    requesterEmail: string | null;
    receivedAt: Date;
  },
  actor: Actor,
): Promise<string | null> {
  const existing = await client.query(`SELECT 1 FROM items WHERE source = $1 AND external_id = $2`, [
    MAIL_REQUEST_SOURCE,
    input.mailItemId,
  ]);
  if (existing.rowCount) return null;
  const app = HUB_APPS[input.app];
  const item = await createItem(
    client,
    {
      kind: "app_request",
      title: `${app?.label ?? input.app} : ${input.title}`.slice(0, 500),
      summary: input.summary,
      contextId: app?.contextId ?? null,
      source: MAIL_REQUEST_SOURCE,
      externalId: input.mailItemId,
      occurredAt: input.receivedAt,
    },
    actor,
  );
  await client.query(
    `INSERT INTO hub_requests (item_id, origin, app, status, priority, requester_name, requester_email, received_at)
     VALUES ($1, 'mail', $2, 'new', $3, $4, $5, $6)`,
    [item.id, input.app, input.priority, input.requesterName, input.requesterEmail, input.receivedAt],
  );
  await linkItems(client, { fromItemId: item.id, toItemId: input.mailItemId, relation: "created_from" }, actor);
  await emitEvent(client, { type: "hub.request_received", actor, itemId: item.id, payload: { app: input.app, origin: "mail" } });
  await notify(client, {
    level: input.priority === "urgent" ? "warning" : "info",
    // Le nom de l'app suffit sur l'écran verrouillé ; le détail est dans SYLAS.
    title: `Nouvelle demande d'un utilisateur de ${app?.label ?? input.app}`,
    href: `/hub?vue=demandes`,
    itemId: item.id,
    source: `automation:demandes-vers-tickets`,
  });
  return item.id;
}

export async function setRequestStatus(
  db: Queryable,
  itemId: string,
  status: "new" | "open" | "waiting" | "closed",
  actor: Actor,
): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE hub_requests SET status = $2 WHERE item_id = $1 AND origin = 'mail'`, [itemId, status]);
    if (!result.rowCount) return false;
    await emitEvent(client, { type: "hub.request_status_changed", actor, itemId, payload: { status } });
    return true;
  });
}
