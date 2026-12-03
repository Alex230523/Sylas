import { z } from "zod";
import { archiveMaintenance, updateMaintenance } from "@/domains/sport/equipment";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/sport/entretiens/:id { label, intervalKm } ; DELETE — ne plus suivre cet entretien. */
export const dynamic = "force-dynamic";

const schema = z.object({ label: z.string(), intervalKm: z.number() });

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await updateMaintenance(getPool(), id, await readJson(request, schema), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await archiveMaintenance(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
