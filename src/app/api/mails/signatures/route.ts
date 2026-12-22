import { listSignatures } from "@/domains/mail/signatures";
import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/mails/signatures — les signatures enregistrées ; POST — enregistrer (remplacer) une signature :
 * { connectorId, contextId?, kind: "full" | "short", body } (`mail.signature.save`).
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    return json({ signatures: await listSignatures(getPool()) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    return json({ signature: await ownerAction(request, "mail.signature.save") });
  } catch (error) {
    return failure(error);
  }
}
