import type { Queryable } from "../../lib/db";
import { isBlockedSender, ownAddresses } from "./blocked";
import { domainOf, sentBy } from "./senders";
import { isSharedDomain } from "./shared-domains";
import { parseUnsubscribe, type UnsubscribeOptions } from "./unsubscribe";

/** Tout ce que les fenêtres « Classer », « Bloquer » et « Se désabonner » d'un mail montrent avant d'agir (étape 11A). */
export type SenderPanel = {
  address: string | null;
  domain: string | null;
  sharedDomain: boolean;
  /** Une adresse d'Alex ne se bloque pas. */
  own: boolean;
  ownDomain: boolean;
  blocked: boolean;
  /** Mails encore en boîte de réception, par portée. */
  inbox: { address: number; domain: number };
  /** Tous ses mails, pour dire ce qu'une règle rétroactive touche. */
  all: { address: number; domain: number };
  unsubscribe: UnsubscribeOptions;
  /** Un désabonnement déjà commencé, et ce qui arrive encore plus de deux jours après. */
  unsubscribed: { at: string; since: number } | null;
  /** D'où vient le classement actuel. */
  project: { label: string; why: string } | null;
  categories: { label: string; why: string }[];
};

export async function senderPanel(db: Queryable, mailId: string): Promise<SenderPanel | null> {
  const m = (
    await db.query<{
      address: string | null;
      folder: string;
      header: string | null;
      project: string | null;
      context_id: string | null;
      corrected: boolean;
      thread_context: string | null;
      address_context: string | null;
      domain_context: string | null;
    }>(
      `SELECT lower(m.from_address) AS address, m.folder, m.list_unsubscribe AS header, x.label AS project, i.context_id,
              t.corrected_at IS NOT NULL AS corrected,
              (SELECT r.context_id FROM mail_rules r WHERE r.connector_id = m.connector_id AND r.context_id IS NOT NULL
                  AND r.thread_key = coalesce(m.thread_id, m.provider_id)) AS thread_context,
              (SELECT s.context_id FROM mail_sender_contexts s WHERE s.sender = lower(m.from_address)) AS address_context,
              (SELECT s.context_id FROM mail_sender_contexts s WHERE s.sender = '@' || split_part(lower(m.from_address), '@', 2)) AS domain_context
         FROM mail_messages m JOIN items i ON i.id = m.item_id
         LEFT JOIN contexts x ON x.id = i.context_id LEFT JOIN mail_triage t ON t.item_id = m.item_id
        WHERE m.item_id = $1`,
      [mailId],
    )
  ).rows[0];
  if (!m) return null;
  const domain = m.address ? domainOf(m.address) : null;
  const count = async (sender: string | null) =>
    (
      await db.query<{ inbox: number; all: number }>(
        `SELECT count(*) FILTER (WHERE m.folder = 'inbox')::int AS inbox, count(*)::int AS all FROM mail_messages m WHERE ${sentBy("$1::text")}`,
        [sender],
      )
    ).rows[0]!;
  const [own, blocked, byAddress, byDomain, asked, categories] = await Promise.all([
    ownAddresses(db),
    isBlockedSender(db, m.address, new Date()),
    count(m.address),
    count(domain),
    db.query<{ at: Date; since: number }>(
      `SELECT u.requested_at AS at, (SELECT count(*)::int FROM mail_messages m
                 WHERE lower(m.from_address) = u.sender AND m.received_at > u.requested_at + interval '2 days') AS since
         FROM mail_unsubscribes u WHERE u.sender = $1`,
      [m.address],
    ),
    db.query<{ label: string; source: string; scope: string | null }>(
      `SELECT c.label, mc.source, r.scope FROM mail_categories mc JOIN communication_categories c ON c.id = mc.category_id
         LEFT JOIN mail_rules r ON r.id = mc.rule_id
        WHERE mc.mail_item_id = $1 AND mc.validation = 'validated' ORDER BY c.position`,
      [mailId],
    ),
  ]);
  const SCOPES: Record<string, string> = {
    thread: "règle de ce fil",
    address: "règle de cette adresse",
    domain: `règle du domaine ${domain?.slice(1) ?? ""}`,
  };
  const why = () => {
    if (m.thread_context === m.context_id) return SCOPES.thread!;
    if (m.corrected) return "corrigé à la main";
    if (m.address_context === m.context_id) return SCOPES.address!;
    if (!m.address_context && m.domain_context === m.context_id) return SCOPES.domain!;
    return "tri automatique ou projet du compte";
  };
  return {
    address: m.address,
    domain,
    sharedDomain: domain ? isSharedDomain(domain) : false,
    own: Boolean(m.address && own.includes(m.address)),
    ownDomain: own.some((a) => domainOf(a) === domain),
    blocked,
    inbox: { address: byAddress.inbox, domain: byDomain.inbox },
    all: { address: byAddress.all, domain: byDomain.all },
    // Dans les Indésirables, un désabonnement confirmerait seulement l'adresse à l'expéditeur.
    unsubscribe: m.folder === "spam" ? { link: null, mail: null } : parseUnsubscribe(m.header, m.address),
    unsubscribed: asked.rows[0] ? { at: asked.rows[0].at.toISOString(), since: asked.rows[0].since } : null,
    project: m.project ? { label: m.project, why: why() } : null,
    categories: categories.rows.map((c) => ({
      label: c.label,
      why: c.scope ? SCOPES[c.scope]! : c.source === "manual" ? "choisie à la main" : "proposée",
    })),
  };
}
