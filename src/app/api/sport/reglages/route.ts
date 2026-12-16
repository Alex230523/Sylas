import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/sport/reglages — réglages du sport. Action `sport.settings.update`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    return json(await ownerAction(request, "sport.settings.update"));
  } catch (error) {
    return failure(error);
  }
}
