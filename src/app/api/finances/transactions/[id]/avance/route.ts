import { z } from "zod";
import { AppError } from "@/lib/errors";
import { advanceSchema, markAdvance } from "@/domains/finances/advances";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/finances/transactions/:id/avance { contextId | null } — dépense
 * avancée pour une entité : la tâche « Se faire rembourser » naît dans son
 * contexte (null : plus une avance, la tâche ouverte est annulée).
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
    const input = await readJson(request, advanceSchema);
    return json(await markAdvance(getPool(), id, input, "owner", requestMeta(request)));
  } catch (error) {
    return failure(error);
  }
}
