import { correctTriage, triageCorrectionSchema } from "@/domains/mail/triage";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/mails/:id/triage { type?, urgency?, contextId?, dueOn? } —
 * correction du tri par Alex : définitive (l'IA ne repasse plus) et gardée
 * pour le jeu de test du tri.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const patch = await readJson(request, triageCorrectionSchema);
    await correctTriage(getPool(), id, patch, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
