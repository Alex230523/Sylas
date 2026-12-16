import { z } from "zod";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PUT /api/finances/transactions/:id/avance { contextId | null } — dépense
 * avancée pour une entité : la tâche « Se faire rembourser » naît dans son
 * contexte (null : plus une avance, la tâche ouverte est annulée).
 * Action `finances.advance.mark`.
 */
export const dynamic = "force-dynamic";

function transactionId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
  return id;
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = transactionId((await params).id);
    return json(await ownerAction(request, "finances.advance.mark", (body) => ({ ...(body as object), id })));
  } catch (error) {
    return failure(error);
  }
}
