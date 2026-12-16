import { z } from "zod";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/finances/transactions/:id/annuler — annule un classement fait seul par Claude (la transaction redevient « à classer »). Action `finances.auto_category.undo`. */
export const dynamic = "force-dynamic";

function transactionId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
  return id;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = transactionId((await params).id);
    await ownerAction(request, "finances.auto_category.undo", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
