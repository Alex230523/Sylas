import { contextCreateSchema, createContext } from "@/lib/contexts/contexts";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/contexts — crée un contexte { id, label, color }. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, contextCreateSchema);
    return json({ context: await createContext(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
