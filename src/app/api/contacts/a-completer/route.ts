import { z } from "zod";
import { listQueue, QUEUE_FILTER_IDS } from "@/domains/crm/completion";
import { getPool } from "@/server/runtime";
import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/contacts/a-completer?filtre=…&personne=… — la file « À compléter » (C8, C12).
 * POST { fingerprint, decision, value?, choiceId? } — répondre à une question (action `crm.queue.decide`).
 */
export const dynamic = "force-dynamic";

const query = z.object({
  filtre: z.enum(QUEUE_FILTER_IDS).optional(),
  personne: z.uuid().optional(),
  limite: z.coerce.number().int().min(1).max(100).optional(),
});

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = query.parse(Object.fromEntries(new URL(request.url).searchParams));
    return json(await listQueue(getPool(), { filter: params.filtre, personId: params.personne, limit: params.limite }));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.queue.decide"));
  } catch (error) {
    return failure(error);
  }
}
