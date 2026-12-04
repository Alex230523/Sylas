import { saveRelief } from "@/domains/homestead/plan";
import { z } from "zod";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/homestead/plan/relief — le relief modelé (hauteurs en centimètres). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, z.object({ relief: z.unknown() }), 600 * 1024);
    await saveRelief(getPool(), input.relief, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
