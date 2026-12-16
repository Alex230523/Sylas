import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/trouvailles { input } — garde une trouvaille « à trier ». Action `homestead.find.capture`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const result = await ownerAction(request, "homestead.find.capture", (body) => body, { maxBytes: 16 * 1024 });
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
