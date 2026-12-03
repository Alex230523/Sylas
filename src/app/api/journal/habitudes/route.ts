import { createHabit, habitInputSchema } from "@/domains/journal/habits";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/journal/habitudes — nouvelle habitude (fréquence, règle de coche automatique facultative). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, habitInputSchema);
    return json({ id: await createHabit(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
