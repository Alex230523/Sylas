import { z } from "zod";
import { AppError } from "@/lib/errors";
import { acceptSuggestion, rejectSuggestion } from "@/domains/finances/categories";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/finances/transactions/:id/proposition { decision: "accepter" | "ecarter" } — la proposition de Claude. */
export const dynamic = "force-dynamic";

const schema = z.object({ decision: z.enum(["accepter", "ecarter"]) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "transaction introuvable");
    const { decision } = await readJson(request, schema);
    if (decision === "accepter") await acceptSuggestion(getPool(), id, "owner");
    else await rejectSuggestion(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
