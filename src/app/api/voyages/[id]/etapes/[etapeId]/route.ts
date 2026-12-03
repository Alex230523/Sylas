import { z } from "zod";
import { moveStop, removeStop, stopPatchSchema, updateStop } from "@/domains/travel/trips";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/voyages/:id/etapes/:etapeId { move } ou { arriveOn, leaveOn, notes } ; DELETE — retire l'étape. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; etapeId: string }> };

const schema = z.union([z.object({ move: z.enum(["up", "down"]) }), stopPatchSchema]);

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, etapeId } = await params;
    const input = await readJson(request, schema);
    if ("move" in input) await moveStop(getPool(), id, etapeId, input.move, "owner");
    else await updateStop(getPool(), id, etapeId, input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, etapeId } = await params;
    await removeStop(getPool(), id, etapeId, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
