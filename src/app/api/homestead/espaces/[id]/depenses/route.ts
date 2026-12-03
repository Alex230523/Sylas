import { z } from "zod";
import { linkSpaceTransaction } from "@/domains/homestead/spaces";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/espaces/:id/depenses — relie une transaction des Finances à l'espace. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { transactionId } = await readJson(request, z.object({ transactionId: z.uuid() }));
    await linkSpaceTransaction(getPool(), id, transactionId, "owner");
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
