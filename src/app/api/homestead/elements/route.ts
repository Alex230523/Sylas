import { createElement, elementInputSchema } from "@/domains/homestead/spaces";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/elements — un élément à prévoir (citerne, panneaux…), rattaché à des espaces. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, elementInputSchema);
    return json({ id: await createElement(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
