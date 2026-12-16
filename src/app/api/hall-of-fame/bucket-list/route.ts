import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/hall-of-fame/bucket-list { title } — ajoute une ligne. Action `hof.bucket.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "hof.bucket.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
