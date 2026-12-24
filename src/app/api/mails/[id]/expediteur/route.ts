import { senderPanel } from "@/domains/mail/sender-panel";
import { AppError } from "@/lib/errors";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/mails/:id/expediteur — ce que montrent « Classer », « Bloquer » et « Se désabonner » avant d'agir. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const panel = await senderPanel(getPool(), uuidParam((await params).id));
    if (!panel) throw new AppError("NOT_FOUND", "Mail introuvable.");
    return json(panel);
  } catch (error) {
    return failure(error);
  }
}
