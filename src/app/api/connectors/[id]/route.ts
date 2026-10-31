import { z } from "zod";
import { setConnectorEnabled } from "@/connectors/store";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/connectors/:id — active ou coupe un connecteur configuré { enabled }. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { enabled } = await readJson(request, z.object({ enabled: z.boolean() }));
    await setConnectorEnabled(getPool(), id, enabled, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
