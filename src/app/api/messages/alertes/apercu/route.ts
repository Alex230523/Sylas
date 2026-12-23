import { previewAlert } from "@/domains/messages/alerts";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/alertes/apercu?fil=… — la règle gagnante, son motif et l'alerte telle qu'elle s'afficherait. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam(new URL(request.url).searchParams.get("fil") ?? "");
    return json(await previewAlert(getPool(), getKeyring(), id));
  } catch (error) {
    return failure(error);
  }
}
