import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/tasks — crée une tâche à partir d'un formulaire complet (titre,
 * échéance, projet…). Avec `link`, la tâche naît reliée à un élément
 * (ex. « Prépare » un événement de l'agenda). Action `tasks.create`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const task = await ownerAction(request, "tasks.create");
    return json({ task }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
