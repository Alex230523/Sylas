import { suggestAccount } from "@/domains/mail/account-choice";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/mails/redaction/compte?projet=…&a=adresse&a=adresse — le compte d'envoi proposé selon le projet et les
 * destinataires, le conflit éventuel, et l'usage des comptes dans le projet (contrôle « compte inhabituel »).
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = new URL(request.url).searchParams;
    return json(await suggestAccount(getPool(), { contextId: params.get("projet") || null, addresses: params.getAll("a").slice(0, 50) }));
  } catch (error) {
    return failure(error);
  }
}
