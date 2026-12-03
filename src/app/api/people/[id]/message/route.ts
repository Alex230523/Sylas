import { AppError } from "@/lib/errors";
import { messageRequestSchema, suggestMessage } from "@/domains/crm/messages";
import { allowRequest } from "@/server/rate-limit";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/people/:id/message { occasion, instruction? } — Claude propose un
 * court message (anniversaire, reprendre contact). Rien n'est envoyé ni gardé.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    if (!allowRequest("crm:message", 10, 60_000)) throw new AppError("RATE_LIMITED", "trop de messages demandés en une minute");
    const { id } = await params;
    const input = await readJson(request, messageRequestSchema);
    return json(await suggestMessage(getPool(), { keyring: getKeyring() }, id, input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
