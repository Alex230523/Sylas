import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { mirrorToThread, mirrorToWaiting } from "./slack-threads";
import { refuseProject } from "./project-suggest";

export const linkInput = z
  .strictObject({
    id: z
      .uuid()
      .or(
        z
          .string()
          .max(180)
          .regex(/^(dm|mention):[A-Z0-9:.]+$/),
      )
      .or(z.string().regex(/^thread:[0-9a-f-]{36}$/)),
    personId: z.uuid().nullable(),
    contextId: z
      .string()
      .max(100)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .nullable(),
    due: z.iso
      .date()
      .refine((value) => value >= "2000-01-01", "Date trop ancienne")
      .nullable(),
    showIdentity: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .refine((data) => !data.showIdentity || (!!data.personId && data.id.startsWith("dm:")), "Choisis un contact pour cet échange privé.");

export async function saveLinks(db: Queryable, data: z.infer<typeof linkInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const shared = !data.id.includes(":");
    const thread = data.id.startsWith("thread:");
    const before = thread
      ? (
          await client.query<{ context_id: string | null }>("SELECT context_id FROM message_threads WHERE id = $1 FOR UPDATE", [
            data.id.slice(7),
          ])
        ).rows[0]?.context_id
      : null;
    const result = await client.query(
      thread
        ? `UPDATE message_threads w SET person_id=$2,context_id=$3,reply_due=$4,link_revision=link_revision+1
WHERE w.id=substr($1,8)::uuid AND NOT $5::boolean AND w.link_revision=$6
AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM crm_people p JOIN items i ON i.id=p.item_id WHERE p.item_id=$2 AND i.archived_at IS NULL AND p.sync_state<>'pending_delete'))
AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM contexts c WHERE c.id=$3 AND c.archived_at IS NULL))
RETURNING id`
        : shared
          ? `UPDATE shared_messages w SET person_id=$2,context_id=$3,reply_due=$4,link_revision=link_revision+1
WHERE w.id=$1 AND NOT $5::boolean AND w.link_revision=$6
AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM crm_people p JOIN items i ON i.id=p.item_id WHERE p.item_id=$2 AND i.archived_at IS NULL AND p.sync_state<>'pending_delete'))
AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM contexts c WHERE c.id=$3 AND c.archived_at IS NULL))
RETURNING id`
          : `UPDATE slack_waiting w SET person_id=$2,context_id=$3,reply_due=$4,show_identity=$5,link_revision=link_revision+1
WHERE w.id=$1 AND w.status='waiting' AND w.link_revision=$6
AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM crm_people p JOIN items i ON i.id=p.item_id WHERE p.item_id=$2 AND i.archived_at IS NULL AND p.sync_state<>'pending_delete'))
AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM contexts c WHERE c.id=$3 AND c.archived_at IS NULL))
RETURNING id`,
      [data.id, data.personId, data.contextId, data.due, data.showIdentity, data.revision],
    );
    if (!result.rows.length)
      throw new AppError("CONFLICT", "Échange modifié ou lien indisponible. Actualise les messages et vérifie les champs.");
    // Slack : la conversation et son échange en attente gardent les mêmes choix (16A).
    if (thread) await mirrorToWaiting(client, data.id.slice(7));
    else if (!shared) {
      const linked = await mirrorToThread(client, data.id);
      if (linked?.before && linked.before !== data.contextId) await refuseProject(client, linked.threadId, linked.before);
    }
    // Un projet retiré par Alex est une correction : SYLAS ne le propose plus pour cette conversation (15B).
    if (before && before !== data.contextId) await refuseProject(client, data.id.slice(7), before);
    if (thread) await emitEvent(client, { type: "messages.thread_settings_changed", actor, payload: { setting: "links", value: true } });
    else
      await emitEvent(client, { type: shared ? "messages.shared_changed" : "slack.waiting_changed", actor, payload: { action: "links" } });
    return { saved: true };
  });
}

export async function contactOptions(db: Queryable) {
  return (
    await db.query<{ id: string; label: string }>(`SELECT i.id, i.title AS label FROM crm_people p JOIN items i ON i.id=p.item_id
WHERE i.archived_at IS NULL AND p.sync_state<>'pending_delete' ORDER BY lower(i.title),i.id`)
  ).rows;
}

export async function notificationIdentity(db: Queryable, id: string) {
  const row = (
    await db.query<{ person: string; context: string | null }>(
      `SELECT i.title AS person, c.label AS context FROM slack_waiting w
JOIN crm_people p ON p.item_id=w.person_id AND p.sync_state<>'pending_delete'
JOIN items i ON i.id=p.item_id AND i.archived_at IS NULL
LEFT JOIN contexts c ON c.id=w.context_id AND c.archived_at IS NULL
LEFT JOIN message_threads t ON t.id=w.thread_id
WHERE t.private_mode IS NOT TRUE AND w.id=$1 AND w.status='waiting' AND w.kind='dm' AND w.show_identity`,
      [id],
    )
  ).rows[0];
  return row ? [row.person, row.context].filter(Boolean).join(" · ").slice(0, 130) : null;
}
