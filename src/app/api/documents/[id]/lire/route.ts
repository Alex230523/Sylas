import { readDocumentWithClaude } from "@/domains/documents/reading";
import { assertSameOrigin, failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/documents/:id/lire — (re)fait lire un document du coffre par Claude. Connexion récente. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const id = uuidParam((await params).id);
    const reading = await readDocumentWithClaude(getPool(), { keyring: getKeyring() }, id, "owner");
    return json(reading.status === "done" ? { status: "done", proposals: reading.proposals } : reading);
  } catch (error) {
    return failure(error);
  }
}
