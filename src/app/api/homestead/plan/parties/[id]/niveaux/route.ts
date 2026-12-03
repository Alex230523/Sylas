import { addLevel } from "@/domains/homestead/plan";
import { z } from "zod";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/parties/:id/niveaux — ajoute un étage (`up`) ou un sous-sol (`down`) à un bâtiment. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const input = await readJson(request, z.object({ direction: z.enum(["up", "down"]) }));
    return json({ level: await addLevel(getPool(), id, input.direction, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
