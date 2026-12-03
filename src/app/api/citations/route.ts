import { createQuote, quoteInputSchema } from "@/domains/notes/quotes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/citations — une citation (pour la citation du jour du cockpit). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, quoteInputSchema);
    return json({ id: await createQuote(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
