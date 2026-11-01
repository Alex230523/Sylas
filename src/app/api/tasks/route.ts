import { z } from "zod";
import { createTask, createTaskLinkedTo, dueTimeNeedsDate, taskFieldsSchema } from "@/domains/tasks/tasks";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/tasks — crée une tâche à partir d'un formulaire complet (titre,
 * échéance, projet…). Avec `link`, la tâche naît reliée à un élément
 * (ex. « Prépare » un événement de l'agenda).
 */
export const dynamic = "force-dynamic";

// Une tâche saisie dans SYLAS a toujours la source « sylas » : l'import passe par son propre script.
const bodySchema = dueTimeNeedsDate(
  taskFieldsSchema.omit({ source: true, externalId: true }).extend({
    link: z.object({ itemId: z.uuid(), relation: z.enum(["prepares", "follows_up", "related"]) }).nullish(),
  }),
);

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { link, ...input } = await readJson(request, bodySchema);
    const task = link ? await createTaskLinkedTo(getPool(), input, link, "owner") : await createTask(getPool(), input, "owner");
    return json({ task }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
