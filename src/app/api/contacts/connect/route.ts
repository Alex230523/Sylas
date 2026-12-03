import { connectContacts, contactsConnectSchema } from "@/connectors/contacts-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/contacts/connect — branche les contacts iCloud : identifiant Apple
 * et mot de passe d'application, ou `{ useCalendarAccount: true }` pour
 * reprendre ceux de l'agenda. Essayés avant d'être gardés. Connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, contactsConnectSchema);
    return json(await connectContacts(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
