import { addStandardSteps, getPart } from "@/domains/homestead/plan";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/parties/:id/etapes — crée les étapes types de la partie (recherche, plan, devis, permis, travaux, finitions). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const part = await getPart(getPool(), id);
    if (!part || part.archived) throw new AppError("NOT_FOUND", "partie introuvable");
    if (!part.spaceId) throw new AppError("INVALID_INPUT", "planifie d'abord cette partie");
    return json({ created: await addStandardSteps(getPool(), part.spaceId, part.name, "owner") });
  } catch (error) {
    return failure(error);
  }
}
