import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";

/**
 * Projets secondaires d'une conversation (Communication V7, MSG5, choix 22 à 26, étape 15A) : pour le fil entier, jamais
 * pour un message seul, et seulement parmi les projets qui existent. Le projet principal garde sa place dans les liens
 * de la conversation ; lui seul décide des alertes et du classement des pièces.
 */
export const threadProjectsInput = z.strictObject({
  threadId: z.uuid(),
  projectIds: z
    .array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/))
    .max(10)
    .transform((ids) => [...new Set(ids)]),
});

export async function setThreadProjects(db: Queryable, input: z.input<typeof threadProjectsInput>, actor: Actor) {
  const data = threadProjectsInput.parse(input);
  return withTransaction(db, async (client) => {
    const thread = (
      await client.query<{ context_id: string | null }>("SELECT context_id FROM message_threads WHERE id = $1 FOR UPDATE", [data.threadId])
    ).rows[0];
    if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    if (data.projectIds.length && !thread.context_id) throw new AppError("CONFLICT", "Choisis d'abord le projet principal.");
    const known = new Set((await listContexts(client)).filter((c) => !c.archived_at && isProjectContext(c)).map((c) => c.id));
    if (data.projectIds.some((id) => !known.has(id))) throw new AppError("INVALID_INPUT", "Projet inconnu ou archivé.");
    const wanted = data.projectIds.filter((id) => id !== thread.context_id);
    await client.query("DELETE FROM message_thread_contexts WHERE thread_id = $1 AND NOT (context_id = ANY($2))", [data.threadId, wanted]);
    await client.query("INSERT INTO message_thread_contexts (thread_id, context_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING", [
      data.threadId,
      wanted,
    ]);
    await emitEvent(client, {
      type: "messages.thread_settings_changed",
      actor,
      payload: { setting: "projects", value: wanted.length > 0 },
    });
    return { projects: wanted.length };
  });
}

/** Condition SQL : la conversation `t` sert ce projet, principal ou secondaire (`param` : « $3 »). */
export const inProjectSql = (param: string) =>
  `(t.context_id = ${param} OR EXISTS (SELECT 1 FROM message_thread_contexts tc WHERE tc.thread_id = t.id AND tc.context_id = ${param}))`;
