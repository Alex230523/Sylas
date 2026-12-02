import { z } from "zod";
import { setMailHandled } from "@/domains/mail/inbox";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/mails/:id { handled } — « Traité » dans SYLAS (le mail quitte « À traiter »). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { handled } = await readJson(request, z.object({ handled: z.boolean() }));
    await setMailHandled(getPool(), id, handled);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
