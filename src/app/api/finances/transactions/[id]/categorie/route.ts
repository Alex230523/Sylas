import { z } from "zod";
import { AppError } from "@/lib/errors";
import { setTransactionCategory } from "@/domains/finances/categories";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/finances/transactions/:id/categorie { categoryId | null } — le choix
 * d'Alex, appliqué tout de suite dans SYLAS, puis écrit dans Actual par le worker.
 */
export const dynamic = "force-dynamic";

const schema = z.object({ categoryId: z.string().min(1).max(100).nullable() });

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
    const { categoryId } = await readJson(request, schema);
    await setTransactionCategory(getPool(), id, categoryId, "alex", "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
