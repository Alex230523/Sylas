import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/suivis — { mailItemId, days? } : suivre la réponse au dernier envoi d'un fil (`mail.followup.start`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ followup: await ownerAction(request, "mail.followup.start") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
