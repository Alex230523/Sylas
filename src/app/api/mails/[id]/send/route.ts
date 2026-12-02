import { draftInputSchema, queueReply } from "@/domains/mail/drafts";
import { retryReply } from "@/domains/mail/outbox";
import { z } from "zod";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/mails/:id/send { to, cc, subject, body, followUp } — « Envoyer » :
 * la réponse, telle qu'Alex la voit, part dans la boîte d'envoi du compte
 * (envoyée par le worker en quelques secondes, sans jamais de doublon).
 * Avec { retry: true } : renvoie une réponse en échec.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const bodySchema = z.union([z.object({ retry: z.literal(true) }), draftInputSchema]);

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, bodySchema);
    if ("retry" in input) {
      await retryReply(getPool(), id, "owner");
      return json({ ok: true });
    }
    return json({ draft: await queueReply(getPool(), id, input, "owner", requestMeta(request)) }, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}
