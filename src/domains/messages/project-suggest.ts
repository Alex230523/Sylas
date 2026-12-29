import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { mirrorToWaiting } from "./slack-threads";
import { mentionsProject, proposeProjects, titleNames, type ProjectProposal } from "./project-rules";
import { parseEntry } from "./plain-text";

/**
 * « Associer cette conversation à… » (Communication V7, MSG5, choix 22 à 26, étape 15B) : lu à l'ouverture d'une
 * conversation sans projet, jamais appliqué sans Alex. Le rôle d'une personne ne vaut que pour une conversation directe :
 * il ne décide pas d'un groupe. Rien n'est tiré d'une conversation privée ou exclue, aucune IA.
 */
const DAYS = 60;
const LIMIT = 300;

export async function suggestProjects(db: Queryable, keys: Keyring, threadId: string): Promise<ProjectProposal[]> {
  const thread = (
    await db.query<{
      kind: string;
      title: string | null;
      person_id: string | null;
      person: string | null;
      person_context: string | null;
      skip: boolean;
    }>(
      `SELECT t.kind, t.title_encrypted AS title, t.person_id, i.title AS person, i.context_id AS person_context,
              (t.context_id IS NOT NULL OR t.private_mode OR t.excluded_at IS NOT NULL) AS skip
         FROM message_threads t LEFT JOIN items i ON i.id = t.person_id AND i.archived_at IS NULL WHERE t.id = $1`,
      [threadId],
    )
  ).rows[0];
  if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
  if (thread.skip) return [];
  const projects = (await listContexts(db)).filter(isProjectContext);
  const direct = thread.kind === "direct";
  const [roles, refusals, entries] = await Promise.all([
    direct && thread.person_id
      ? db.query<{ context_id: string; label: string; since: Date }>(
          `SELECT r.context_id, t.label, r.created_at AS since FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id
            WHERE r.person_item_id = $1 AND r.context_id IS NOT NULL AND r.validation = 'validated'
              AND (r.ended_on IS NULL OR r.ended_on >= $2::date) ORDER BY t.position`,
          [thread.person_id, localDate()],
        )
      : null,
    db.query<{ context_id: string; refused_at: Date }>("SELECT context_id, refused_at FROM message_project_refusals WHERE thread_id = $1", [
      threadId,
    ]),
    db.query<{ id: string; content: string; sent_at: Date }>(
      `SELECT id, content_encrypted AS content, sent_at FROM message_entries
        WHERE thread_id = $1 AND deleted_at IS NULL AND text_length > 2 AND sent_at > now() - make_interval(days => ${DAYS})
        ORDER BY sort_key DESC, id DESC LIMIT ${LIMIT}`,
      [threadId],
    ),
  ]);
  const texts = entries.rows.map((e) => ({
    at: e.sent_at,
    text: (parseEntry(decryptField(keys, e.content, `message_entries/${e.id}`)) as { text: string }).text,
  }));
  const title = thread.title && !direct ? decryptField(keys, thread.title, `message_threads/${threadId}`) : "";
  const refused = new Map(refusals.rows.map((r) => [r.context_id, r.refused_at]));
  return proposeProjects(
    projects.map((p) => ({
      id: p.id,
      label: p.label,
      roles: roles?.rows.filter((r) => r.context_id === p.id) ?? [],
      filed: direct && thread.person_context === p.id,
      titled: titleNames(title, p.label),
      mentions: texts.filter((t) => mentionsProject(t.text, p.label)).map((t) => t.at),
      refusedAt: refused.get(p.id) ?? null,
    })),
    thread.person,
  );
}

/** Retenir qu'un projet ne convient pas à cette conversation ; un refus plus récent remplace l'ancien. */
export const refuseProject = (db: Queryable, threadId: string, contextId: string) =>
  db.query(
    `INSERT INTO message_project_refusals (thread_id, context_id) VALUES ($1, $2)
     ON CONFLICT (thread_id, context_id) DO UPDATE SET refused_at = now()`,
    [threadId, contextId],
  );

export const associateInput = z.strictObject({
  threadId: z.uuid(),
  projectId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  accept: z.boolean(),
});

export async function associateThread(db: Queryable, input: z.input<typeof associateInput>, actor: Actor) {
  const data = associateInput.parse(input);
  return withTransaction(db, async (client) => {
    const thread = (
      await client.query<{ context_id: string | null }>("SELECT context_id FROM message_threads WHERE id = $1 FOR UPDATE", [data.threadId])
    ).rows[0];
    if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    if (!(await listContexts(client)).some((c) => c.id === data.projectId && isProjectContext(c)))
      throw new AppError("INVALID_INPUT", "Projet inconnu ou archivé.");
    if (data.accept) {
      // Un choix fait entre-temps ailleurs l'emporte toujours sur une proposition.
      if (thread.context_id) throw new AppError("CONFLICT", "Cette conversation a déjà un projet ou un contexte.");
      await client.query("UPDATE message_threads SET context_id = $2, link_revision = link_revision + 1 WHERE id = $1", [
        data.threadId,
        data.projectId,
      ]);
      await mirrorToWaiting(client, data.threadId);
      await client.query("DELETE FROM message_project_refusals WHERE thread_id = $1 AND context_id = $2", [data.threadId, data.projectId]);
    } else await refuseProject(client, data.threadId, data.projectId);
    await emitEvent(client, {
      type: "messages.thread_settings_changed",
      actor,
      payload: { setting: "association", value: data.accept },
    });
    return { associated: data.accept };
  });
}
