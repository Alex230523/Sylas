import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/mails/suivis/delais — { contextId, days | null } : délai de relance d'un projet (`mail.followup.delay.set`). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "mail.followup.delay.set");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
