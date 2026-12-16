import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/maison/relire — « Relire la maison » : le worker relit Home Assistant dans la minute. Action `home.refresh`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "home.refresh", () => ({})));
  } catch (error) {
    return failure(error);
  }
}
