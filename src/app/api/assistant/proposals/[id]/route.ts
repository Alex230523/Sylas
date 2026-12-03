import { z } from "zod";
import { acceptProposal, rejectProposal } from "@/domains/assistant/proposals";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/assistant/proposals/:id { decision: "accept" | "reject" } — la
 * décision d'Alex sur une proposition de l'IA. « accept » l'exécute (création
 * de la tâche, envoi vers Apple Calendar ou vers l'application…) ; si elle
 * ne peut plus s'appliquer, elle passe « échouée » avec la raison.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { decision } = await readJson(request, z.object({ decision: z.enum(["accept", "reject"]) }));
    const proposal =
      decision === "accept"
        ? await acceptProposal(getPool(), id, "owner", requestMeta(request), getKeyring())
        : await rejectProposal(getPool(), id, "owner", requestMeta(request));
    return json({ proposal });
  } catch (error) {
    return failure(error);
  }
}
