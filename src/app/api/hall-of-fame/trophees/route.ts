import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/hall-of-fame/trophees — ajoute un trophée. Action `hof.trophy.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "hof.trophy.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
