import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/lignes — trace une ligne de réseau. Action `homestead.line.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.line.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
