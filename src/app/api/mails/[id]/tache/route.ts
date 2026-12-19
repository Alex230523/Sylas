import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/:id/tache — crée la tâche liée au mail (plan unique 22), ou rend celle qui existe
 * déjà : jamais deux fois. Action `mail.task.create`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const task = await ownerAction(request, "mail.task.create", () => ({ id }));
    return json({ task, notice: task.created ? `Tâche créée : « ${task.title} ».` : `La tâche existait déjà : « ${task.title} ».` });
  } catch (error) {
    return failure(error);
  }
}
