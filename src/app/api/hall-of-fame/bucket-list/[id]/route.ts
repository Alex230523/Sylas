import { z } from "zod";
import { removeBucketItem, renameBucketItem, setBucketDone } from "@/domains/halloffame/bucket";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/hall-of-fame/bucket-list/:id { done? , title? } — cocher, décocher, renommer ; DELETE — retirer. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const schema = z
  .object({ done: z.boolean().optional(), title: z.string().max(300).optional() })
  .refine((v) => v.done !== undefined || v.title !== undefined, "rien à modifier");

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, schema);
    if (input.title !== undefined) await renameBucketItem(getPool(), id, input.title, "owner");
    if (input.done !== undefined) await setBucketDone(getPool(), id, input.done, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await removeBucketItem(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
