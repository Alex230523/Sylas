import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/finances/biens — ajoute un bien immobilier. Action `finances.property.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "finances.property.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
