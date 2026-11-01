import { z } from "zod";
import { setModuleEnabled } from "@/lib/modules/settings";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/modules/:id — active ou coupe un module livré { enabled }. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { enabled } = await readJson(request, z.object({ enabled: z.boolean() }));
    await setModuleEnabled(getPool(), id, enabled, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
