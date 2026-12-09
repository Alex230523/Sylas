import { conflictChoiceSchema, resolveConflict } from "@/domains/calendar/events";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/calendar/events/:id/conflit — tranche un conflit avec Apple Calendar :
 * garder sa version (`theirs`) ou reprendre la modification faite dans SYLAS (`mine`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const input = await readJson(request, conflictChoiceSchema, 1024);
    await resolveConflict(getPool(), id, input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
