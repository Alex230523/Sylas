import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/terrains — ajoute une annonce de terrain (ou retrouve celle qui existe). Action `homestead.listing.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const result = await ownerAction(request, "homestead.listing.create");
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
