import { subThread } from "@/domains/messages/threads";
import { AppError } from "@/lib/errors";
import { isModuleEnabled } from "@/lib/modules/settings";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/fils/:id/reponses?message=<id> — un fil de réponses Slack : le message d'origine, puis ses réponses. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    if (!(await isModuleEnabled(pool, "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
    const entryId = uuidParam(new URL(request.url).searchParams.get("message") ?? "");
    return json(await subThread(pool, getKeyring(), id, entryId), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
