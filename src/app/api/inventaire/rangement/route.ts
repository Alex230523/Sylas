import { placeItem, placeSchema, unplaceItem, unplaceSchema } from "@/domains/inventory/library";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/inventaire/rangement — pose un livre sur une étagère (au rang
 * voulu, ou au bout) ; DELETE — le retire de son étagère dans une maison.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, placeSchema, 1024);
    return json({ position: await placeItem(getPool(), input, "owner") });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, unplaceSchema, 1024);
    await unplaceItem(getPool(), input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
