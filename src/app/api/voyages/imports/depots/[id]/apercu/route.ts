import { z } from "zod";
import { importOptionsSchema } from "@/domains/travel/pin-traveler-import";
import { previewDeposit } from "@/domains/travel/pin-traveler-deposits";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/voyages/imports/depots/:id/apercu — l'aperçu d'un dépôt en attente, avec les choix d'Alex. Lecture seule. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const body = await readJson(request, z.object({ options: importOptionsSchema.prefault({}) }), 2 * 1024 * 1024);
    return json(await previewDeposit(getPool(), uuidParam((await params).id), body.options));
  } catch (error) {
    return failure(error);
  }
}
