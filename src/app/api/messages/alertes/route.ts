import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/alertes — réglage général des alertes et de leur contenu. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.alerts.settings"));
  } catch (error) {
    return failure(error);
  }
}
