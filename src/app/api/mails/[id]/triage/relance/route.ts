import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/:id/triage/relance — remet un mail « en échec » ou « ignoré » dans la file du tri. Action `mail.triage.requeue`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "mail.triage.requeue", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
