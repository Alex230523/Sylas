import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/projects — crée un projet. Action `tasks.project.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ project: await ownerAction(request, "tasks.project.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
