import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";
import { listCompositions } from "@/domains/mail/compositions";
import { followupDelays } from "@/domains/mail/followups";
import { DEFAULT_FOLLOWUP_DAYS } from "@/domains/mail/followup-rules";
import { listMailAccounts } from "@/domains/mail/inbox";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { sendFormatOf } from "@/domains/mail/send-format";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/mails/redaction — enregistrer un mail en cours de rédaction : { id?, revision, connectorId, to, cc, bcc,
 * subject, document, contextId?, followUp? } (`mail.compose.save`). Une révision dépassée est refusée (409).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ composition: await ownerAction(request, "mail.compose.save") });
  } catch (error) {
    return failure(error);
  }
}

/**
 * GET /api/mails/redaction — de quoi ouvrir une fenêtre de rédaction : comptes (et leur voie d'envoi, HTML ou texte
 * seul), projets existants, brouillons ouverts.
 */
export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const pool = getPool();
    const [accounts, contexts, compositions, routes, delays] = await Promise.all([
      listMailAccounts(pool),
      listContexts(pool),
      listCompositions(pool),
      pool.query<{ id: string; kind: string; config: { sendFormat?: unknown } }>(
        `SELECT id, kind, config FROM connectors WHERE kind IN ('gmail', 'outlook-graph')`,
      ),
      followupDelays(pool),
    ]);
    const formats = new Map(routes.rows.map((r) => [r.id, sendFormatOf(r.kind, r.config)]));
    return json({
      accounts: accounts
        .filter((a) => a.enabled)
        .map((a) => ({ id: a.id, label: a.label, address: a.address, contextId: a.contextId, sendFormat: formats.get(a.id) ?? "html" })),
      projects: contexts.filter((c) => isProjectContext(c) && !c.archived_at).map((c) => ({ id: c.id, label: c.label })),
      followUpDays: { default: DEFAULT_FOLLOWUP_DAYS, projects: delays },
      compositions: compositions.map((c) => ({ id: c.id, subject: c.subject, status: c.status, updatedAt: c.updatedAt })),
    });
  } catch (error) {
    return failure(error);
  }
}
