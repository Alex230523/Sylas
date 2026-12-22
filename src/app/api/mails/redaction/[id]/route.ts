import { AppError } from "@/lib/errors";
import { getComposition } from "@/domains/mail/compositions";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/mails/redaction/:id — reprendre un brouillon dans sa fenêtre (destinataires, document, révision). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const composition = await getComposition(getPool(), (await params).id);
    if (!composition || composition.status === "discarded") throw new AppError("NOT_FOUND", "Ce brouillon n'existe plus.");
    return json({ composition });
  } catch (error) {
    return failure(error);
  }
}
