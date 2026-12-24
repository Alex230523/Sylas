import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/streameo/a-voir — ajoute une envie à la liste « À voir ». Action `streameo.watchlist.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "streameo.watchlist.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
