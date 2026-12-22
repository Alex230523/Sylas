import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";
import { listCompositions } from "@/domains/mail/compositions";
import { listMailAccounts } from "@/domains/mail/inbox";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/mails/redaction — enregistrer un nouveau mail en cours de rédaction : { id?, revision, connectorId, to, cc,
 * bcc, subject, document, contextId? } (`mail.compose.save`). Une révision dépassée est refusée (409).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ composition: await ownerAction(request, "mail.compose.save") });
  } catch (error) {
    return failure(error);
  }
}

/** GET /api/mails/redaction — de quoi ouvrir une fenêtre de rédaction : comptes, projets existants, brouillons ouverts. */
export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const pool = getPool();
    const [accounts, contexts, compositions] = await Promise.all([listMailAccounts(pool), listContexts(pool), listCompositions(pool)]);
    return json({
      accounts: accounts.filter((a) => a.enabled).map((a) => ({ id: a.id, label: a.label, address: a.address, contextId: a.contextId })),
      projects: contexts.filter((c) => isProjectContext(c) && !c.archived_at).map((c) => ({ id: c.id, label: c.label })),
      compositions: compositions.map((c) => ({ id: c.id, subject: c.subject, status: c.status, updatedAt: c.updatedAt })),
    });
  } catch (error) {
    return failure(error);
  }
}
