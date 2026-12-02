import { z } from "zod";
import { removeShoppingItem, setShoppingDone } from "@/domains/health/shopping";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/shopping/:id { done } — coche ou décoche une ligne
 * DELETE /api/shopping/:id — retire la ligne
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { done } = await readJson(request, z.object({ done: z.boolean() }));
    await setShoppingDone(getPool(), id, done, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await removeShoppingItem(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
