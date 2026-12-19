import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { linkItems } from "../../lib/items/links";
import { createTask } from "../tasks/tasks";
import { senderLabel } from "./message";

/**
 * Plan unique 22 : la tâche liée à un mail, créée depuis sa fenêtre. Même
 * forme que la règle « Mail → tâche » (titre tiré du résumé, échéance et
 * casquette du mail, lien « Créé depuis ») ; jamais deux fois : un mail qui
 * a déjà sa tâche la rend telle quelle.
 */

export type MailTask = { id: string; title: string; created: boolean };

/** La tâche déjà créée depuis ce mail (lien « Créé depuis »), la plus récente. */
export async function taskFromMail(db: Queryable, mailItemId: string): Promise<{ id: string; title: string; status: string } | null> {
  if (!z.uuid().safeParse(mailItemId).success) return null;
  return (
    (
      await db.query<{ id: string; title: string; status: string }>(
        `SELECT ti.id, ti.title, t.status FROM item_links l
           JOIN tasks t ON t.item_id = l.from_item_id
           JOIN items ti ON ti.id = t.item_id AND ti.archived_at IS NULL
          WHERE l.to_item_id = $1 AND l.relation = 'created_from'
          ORDER BY ti.created_at DESC LIMIT 1`,
        [mailItemId],
      )
    ).rows[0] ?? null
  );
}

/** Le titre que la tâche prendra : le résumé du tri, sinon l'objet, sans « Re : ». */
export function mailTaskTitle(mail: { summary: string | null; subject: string }): string {
  const subject = mail.subject.replace(/^\s*((re|tr|fw|fwd)\s*:\s*)+/i, "").trim();
  return (mail.summary?.trim() || subject || "Traiter un mail").slice(0, 300);
}

export async function createTaskFromMail(db: Queryable, mailItemId: string, actor: Actor): Promise<MailTask> {
  if (!z.uuid().safeParse(mailItemId).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const mail = (
      await client.query<{
        subject: string;
        summary: string | null;
        due_on: string | null;
        urgency: number | null;
        context_id: string | null;
        from_address: string | null;
        from_name: string | null;
      }>(
        `SELECT m.subject, tr.summary, tr.due_on::text, tr.urgency, i.context_id, m.from_address, m.from_name
           FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
           LEFT JOIN mail_triage tr ON tr.item_id = m.item_id
          WHERE m.item_id = $1 FOR UPDATE OF m`,
        [mailItemId],
      )
    ).rows[0];
    if (!mail) throw new AppError("NOT_FOUND");
    // Le verrou sur le mail range deux clics l'un derrière l'autre : le second trouve la tâche du premier.
    const existing = await taskFromMail(client, mailItemId);
    if (existing) return { id: existing.id, title: existing.title, created: false };
    const title = mailTaskTitle(mail);
    const task = await createTask(
      client,
      {
        title,
        dueOn: mail.due_on,
        contextId: mail.context_id,
        importance: (mail.urgency ?? 2) >= 4 ? 4 : mail.urgency === 3 ? 3 : 2,
        notes:
          `Mail de ${senderLabel(mail.from_address ? { name: mail.from_name, address: mail.from_address } : null)} : « ${mail.subject} »`.slice(
            0,
            2000,
          ),
      },
      actor,
    );
    await linkItems(client, { fromItemId: task.id, toItemId: mailItemId, relation: "created_from" }, actor);
    return { id: task.id, title, created: true };
  });
}
