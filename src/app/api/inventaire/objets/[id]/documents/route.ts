import { z } from "zod";
import { attachDocument } from "@/domains/inventory/objects";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/objets/:id/documents — relie une facture ou une garantie des Documents à l'objet. */
export const dynamic = "force-dynamic";

const schema = z.object({ documentId: z.uuid() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, schema, 1024);
    await attachDocument(getPool(), id, input.documentId, "owner");
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
