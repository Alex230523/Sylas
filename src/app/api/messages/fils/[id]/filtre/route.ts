import { filterThread, threadFilterQuery } from "@/domains/messages/thread-filter";
import { AppError } from "@/lib/errors";
import { isModuleEnabled } from "@/lib/modules/settings";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/fils/:id/filtre?type=…&auteur=…&avant=<clé>:<id> — les messages d'un groupe qui répondent à un filtre. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    if (!(await isModuleEnabled(pool, "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
    const p = new URL(request.url).searchParams;
    const before = p.get("avant");
    const match = before ? /^(.{1,120}):([0-9a-f-]{36})$/i.exec(before) : null;
    if (before && !match) throw new AppError("INVALID_INPUT", "Curseur invalide.");
    const input = threadFilterQuery.parse({
      type: p.get("type") ?? undefined,
      author: p.get("auteur") ?? undefined,
      before: match ? { sortKey: match[1]!, id: match[2]! } : undefined,
    });
    return json(await filterThread(pool, getKeyring(), id, input), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
