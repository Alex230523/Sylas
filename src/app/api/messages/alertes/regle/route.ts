import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/alertes/regle { on: { scope, target }, mode } — la règle d'une cible (« default » la retire). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.alerts.rule"));
  } catch (error) {
    return failure(error);
  }
}
