import { createTicket, ticketInputSchema } from "@/domains/halloffame/tickets";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/hall-of-fame/billets — range un billet (il rejoint seul le voyage de ses dates). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, ticketInputSchema);
    return json({ id: await createTicket(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
