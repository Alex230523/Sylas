import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/redaction/:id/envoyer — { revision } : envoyer la révision affichée, une seule fois (`mail.compose.send`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "mail.compose.send", (body) => ({ ...(body as object), id })));
  } catch (error) {
    return failure(error);
  }
}
