import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * POST /api/mails/redaction/:id/versions/:vid/restaurer — { revision } : restaurer le texte de cette version en une
 * nouvelle version (`mail.compose.restore`). Destinataires, compte, pièces et signature restent ceux d'aujourd'hui.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; vid: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const { id, vid } = await params;
    const body = await ownerAction(request, "mail.compose.restore", (input) => ({
      ...(input as object),
      draftId: uuidParam(id),
      versionId: uuidParam(vid),
    }));
    return json(body);
  } catch (error) {
    return failure(error);
  }
}
