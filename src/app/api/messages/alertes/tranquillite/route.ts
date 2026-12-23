import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/alertes/tranquillite { days, startsAt, endsAt } — ajouter une période de tranquillité. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.quiet.add"));
  } catch (error) {
    return failure(error);
  }
}
