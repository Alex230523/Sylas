import { refreshHome } from "@/connectors/home-accounts";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/maison/relire — « Relire la maison » : le worker relit Home Assistant dans la minute. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    return json(await refreshHome(getPool(), "owner"));
  } catch (error) {
    return failure(error);
  }
}
