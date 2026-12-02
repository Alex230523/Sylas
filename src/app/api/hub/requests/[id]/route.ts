import { z } from "zod";
import { AppError } from "@/lib/errors";
import { setRequestStatus } from "@/domains/hub/requests";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH /api/hub/requests/:id { status } — suivi d'une demande repérée dans
 * un mail (« Demandes → tickets ») : nouvelle, ouverte, en attente, fermée.
 * Celles qui viennent d'une application se gèrent dans l'application.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { status } = await readJson(request, z.object({ status: z.enum(["new", "open", "waiting", "closed"]) }));
    if (!(await setRequestStatus(getPool(), id, status))) throw new AppError("NOT_FOUND");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
