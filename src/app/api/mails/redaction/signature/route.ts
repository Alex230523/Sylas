import { suggestSignature } from "@/domains/mail/signatures";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/mails/redaction/signature?compte=…&projet=…&a=adresse&brouillon=… — la signature proposée pour ce mail
 * (complète, courte ou aucune), son motif, et les signatures disponibles pour ce compte et ce projet.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = new URL(request.url).searchParams;
    return json(
      await suggestSignature(getPool(), {
        connectorId: params.get("compte") ?? "",
        contextId: params.get("projet") || null,
        addresses: params.getAll("a").slice(0, 50),
        draftId: params.get("brouillon") || null,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}
