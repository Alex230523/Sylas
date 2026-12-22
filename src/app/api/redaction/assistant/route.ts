import { assistStatus } from "@/domains/writing/assist";
import { failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/redaction/assistant?kind=redaction&chars=320 — l'assistant de rédaction peut-il appeler une IA, laquelle,
 * et pour quel coût maximal : ce qu'Alex voit avant d'accepter qu'un passage parte. Ne lit aucun texte.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const url = new URL(request.url);
    return json(
      await assistStatus(
        getPool(),
        { keyring: getKeyring() },
        { kind: url.searchParams.get("kind") as "redaction", chars: url.searchParams.get("chars") ?? 0 },
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
