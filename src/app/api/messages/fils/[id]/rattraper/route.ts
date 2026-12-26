import { catchUp, catchUpQuery } from "@/domains/messages/catch-up";
import { AppError } from "@/lib/errors";
import { isModuleEnabled } from "@/lib/modules/settings";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/fils/:id/rattraper?depuis=…&apres=<clé>&du=…&au=… — ce qui compte dans une période. Lecture seule. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    if (!(await isModuleEnabled(pool, "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
    const p = new URL(request.url).searchParams;
    const input = catchUpQuery.parse({
      since: p.get("depuis") ?? undefined,
      after: p.get("apres") ?? undefined,
      from: p.get("du") ?? undefined,
      to: p.get("au") ?? undefined,
    });
    return json(await catchUp(pool, getKeyring(), id, input), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
