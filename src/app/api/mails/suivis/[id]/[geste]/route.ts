import { z } from "zod";
import { AppError } from "@/lib/errors";
import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/suivis/:id/clore | rouvrir : le suivi à la main (`mail.followup.close`, `.reopen`) ;
 * POST …/relance : prépare un brouillon de relance, jamais envoyé (`mail.followup.nudge`) ;
 * POST …/ailleurs { entryId, decision, remaining? } : tranche une réponse possible d'une messagerie (`mail.followup.decide`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; geste: string }> };
const decided = z.strictObject({ entryId: z.unknown(), decision: z.unknown(), remaining: z.unknown().optional() });

export async function POST(request: Request, { params }: Context) {
  try {
    const { id: raw, geste } = await params;
    const id = uuidParam(raw);
    if (geste === "clore") return json({ followup: await ownerAction(request, "mail.followup.close", () => ({ id })) });
    if (geste === "rouvrir") return json({ followup: await ownerAction(request, "mail.followup.reopen", () => ({ id })) });
    if (geste === "relance") return json(await ownerAction(request, "mail.followup.nudge", () => ({ id })), { status: 201 });
    if (geste === "ailleurs") return json(await ownerAction(request, "mail.followup.decide", (body) => ({ ...decided.parse(body), id })));
    throw new AppError("NOT_FOUND");
  } catch (error) {
    return failure(error);
  }
}
