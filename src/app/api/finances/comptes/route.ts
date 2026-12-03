import { z } from "zod";
import { accountConsentSchema, setAccountConsent } from "@/connectors/finance-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH /api/finances/comptes { connectorId, remoteId, consentGivenOn, consentDays }
 * Date du consentement donné à la banque pour un compte relié (Actual ne la donne pas).
 */
export const dynamic = "force-dynamic";

const schema = accountConsentSchema.extend({
  connectorId: z.string().min(1).max(60),
  remoteId: z.string().min(1).max(100),
});

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { connectorId, remoteId, ...consent } = await readJson(request, schema);
    await setAccountConsent(getPool(), connectorId, remoteId, consent, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
