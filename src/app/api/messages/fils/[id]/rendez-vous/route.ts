import { threadMeeting } from "@/domains/engagements/meetings";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/messages/fils/:id/rendez-vous — le rendez-vous que SYLAS propose d'ajouter à l'agenda, s'il y en a un.
 * POST { key, answer: "add" | "ignore" } — la réponse d'Alex ; le navigateur n'envoie que l'empreinte.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    return json(await threadMeeting(getPool(), getKeyring(), uuidParam((await params).id)));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const threadId = uuidParam((await params).id);
    return json(await ownerAction(request, "engagements.meeting", (body) => ({ ...(body as object), threadId })));
  } catch (error) {
    return failure(error);
  }
}
