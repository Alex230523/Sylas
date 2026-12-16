import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/journal/habitudes — ajoute une habitude. Action `journal.habit.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "journal.habit.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
