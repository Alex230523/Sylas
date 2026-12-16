import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/tasks/quick { text, destination } — saisie rapide en français
 * (« Appeler le comptable demain 14h #pret »). Depuis la page Tâches, la tâche
 * est directement « à faire » ; depuis Aujourd'hui, elle va « à trier ».
 * Action `tasks.capture`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const task = await ownerAction(request, "tasks.capture", (body) => {
      const { text, destination } = (body ?? {}) as { text?: unknown; destination?: unknown };
      return { text, status: destination ?? "inbox", via: "quick-add" };
    });
    return json({ task }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
