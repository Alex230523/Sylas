import { z } from "zod";
import { linkTripTransaction } from "@/domains/travel/trips";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/voyages/:id/depenses { transactionId } — relie une dépense des Finances au voyage. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { transactionId } = await readJson(request, z.object({ transactionId: z.uuid() }));
    await linkTripTransaction(getPool(), id, transactionId, "owner");
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
