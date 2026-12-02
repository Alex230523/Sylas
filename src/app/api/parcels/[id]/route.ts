import { z } from "zod";
import { parcelStatusSchema, setParcelStatus } from "@/domains/mail/parcels";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/parcels/:id { status } — Alex corrige l'état d'un colis (livré, retourné…). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { status } = await readJson(request, z.object({ status: parcelStatusSchema }));
    await setParcelStatus(getPool(), id, status, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
