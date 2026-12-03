import { z } from "zod";
import { linkPurchase } from "@/domains/inventory/objects";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/objets/:id/achat — relie la transaction d'achat (Finances) à l'objet. */
export const dynamic = "force-dynamic";

const schema = z.object({ transactionId: z.uuid() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, schema, 1024);
    await linkPurchase(getPool(), id, input.transactionId, "owner");
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
