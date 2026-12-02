import { clearDoneShopping } from "@/domains/health/shopping";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/shopping/clear — retire les lignes cochées. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    return json({ removed: await clearDoneShopping(getPool(), "owner") });
  } catch (error) {
    return failure(error);
  }
}
