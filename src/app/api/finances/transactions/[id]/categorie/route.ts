import { z } from "zod";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PUT /api/finances/transactions/:id/categorie { categoryId | null } — le choix
 * d'Alex, appliqué tout de suite dans SYLAS, puis écrit dans Actual par le worker.
 * Action `finances.transaction.categorize`.
 */
export const dynamic = "force-dynamic";

function transactionId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
  return id;
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = transactionId((await params).id);
    await ownerAction(request, "finances.transaction.categorize", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
