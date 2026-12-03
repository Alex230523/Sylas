import { z } from "zod";
import { removeGoal, renameGoal, setGoalStatus } from "@/domains/sport/goals";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/sport/objectifs/:id { status? | title? } — abandonner, reprendre, renommer ; DELETE — retirer. */
export const dynamic = "force-dynamic";

const schema = z.object({
  status: z.enum(["active", "abandoned"]).optional(),
  title: z.string().trim().min(1).max(120).optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, schema);
    if (input.title) await renameGoal(getPool(), id, input.title, "owner");
    if (input.status) await setGoalStatus(getPool(), id, input.status, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await removeGoal(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
