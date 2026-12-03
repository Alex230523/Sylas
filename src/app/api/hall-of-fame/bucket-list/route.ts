import { z } from "zod";
import { addBucketItem } from "@/domains/halloffame/bucket";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/hall-of-fame/bucket-list { title } — une ligne de plus dans la bucket list. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { title } = await readJson(request, z.object({ title: z.string().max(300) }));
    return json({ id: await addBucketItem(getPool(), title, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
