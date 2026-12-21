import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/attente — { mailIds, until } : met des conversations en attente, ou lève l'attente (`mail.snooze`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.snooze"));
  } catch (error) {
    return failure(error);
  }
}
