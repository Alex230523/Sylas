import { z } from "zod";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/finances/transactions/:id/proposition { decision: "accepter" | "ecarter" } — la proposition de Claude. Action `finances.suggestion.decide`. */
export const dynamic = "force-dynamic";

function transactionId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
  return id;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = transactionId((await params).id);
    await ownerAction(request, "finances.suggestion.decide", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
