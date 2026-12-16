import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/streameo/reglages — réglages de Streameo. Action `streameo.settings.update`. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    await ownerAction(request, "streameo.settings.update");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
