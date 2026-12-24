import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/desabonnement { mailId, method } — noter ou préparer un désabonnement (`mail.unsubscribe.start`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.unsubscribe.start"));
  } catch (error) {
    return failure(error);
  }
}
