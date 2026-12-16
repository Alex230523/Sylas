import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contexts — ajoute un contexte. Action `contexts.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ context: await ownerAction(request, "contexts.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
