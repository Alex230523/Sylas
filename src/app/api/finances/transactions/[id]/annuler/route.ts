import { z } from "zod";
import { AppError } from "@/lib/errors";
import { undoAutoCategory } from "@/domains/finances/categories";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/finances/transactions/:id/annuler — annule un classement fait seul par Claude (la transaction redevient « à classer »). */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
    await undoAutoCategory(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
