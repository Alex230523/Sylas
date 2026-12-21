import { z } from "zod";
import { AppError } from "../../lib/errors";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import type { MailAddress, MailAttachment, MailFolder, MailType } from "./message";

/**
 * Lecture de la boîte unifiée (écrans /mails) : vues, recherche, fiche d'un
 * mail. Les comptes (Gmail, Workspace, Outlook) sont mélangés ; chaque mail
 * garde son compte et son contexte.
 */
export const MAIL_VIEWS = ["a-traiter", "boite", "newsletters", "factures", "billets", "commandes", "envoyes", "tout"] as const;
export type MailView = (typeof MAIL_VIEWS)[number];

export const MAIL_VIEW_LABELS: Record<MailView, string> = {
  "a-traiter": "À traiter",
  boite: "Boîte",
  newsletters: "Newsletters",
  factures: "Factures",
  billets: "Billets",
  commandes: "Commandes",
  envoyes: "Envoyés",
  tout: "Tout",
};

const VIEW_FILTERS: Record<MailView, string> = {
  // Ce qui attend Alex : une action, une réponse, une échéance ou une urgence haute.
  "a-traiter": `m.folder = 'inbox' AND m.handled_at IS NULL AND coalesce(t.type, '') <> 'newsletter'
                AND (t.type = 'action' OR t.needs_reply OR t.due_on IS NOT NULL OR t.urgency >= 3 OR t.status IN ('pending', 'failed'))`,
  boite: `m.folder = 'inbox' AND m.handled_at IS NULL AND coalesce(t.type, '') <> 'newsletter'`,
  newsletters: `t.type = 'newsletter' AND m.folder NOT IN ('spam', 'trash') AND m.received_at > now() - interval '60 days'`,
  factures: `t.type = 'facture' AND m.folder NOT IN ('spam', 'trash')`,
  billets: `t.type = 'billet' AND m.folder NOT IN ('spam', 'trash')`,
  commandes: `t.type = 'commande' AND m.folder NOT IN ('spam', 'trash')`,
  envoyes: `m.folder = 'sent'`,
  tout: `m.folder NOT IN ('spam', 'trash')`,
};

export const mailListQuerySchema = z.object({
  view: z.enum(MAIL_VIEWS).default("a-traiter"),
  connectorId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .optional(),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .optional(),
  q: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Pagination : mails reçus avant cette date. */
  before: z.coerce.date().optional(),
});

export type MailListItem = {
  itemId: string;
  connectorId: string;
  accountLabel: string;
  from: MailAddress | null;
  subject: string;
  summary: string | null;
  receivedAt: Date;
  folder: MailFolder;
  isRead: boolean;
  /** L'étoile du fournisseur, qui fait entrer dans « Important » (V7 M5). */
  isStarred: boolean;
  handled: boolean;
  hasAttachments: boolean;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  /** L'expéditeur est dans le carnet de contacts (demande d'Alex du 17/12 : ces mails d'abord). */
  knownSender: boolean;
  triage: {
    status: "pending" | "done" | "skipped" | "failed";
    type: MailType | null;
    urgency: number | null;
    dueOn: string | null;
    needsReply: boolean | null;
    method: "ai" | "rules" | "owner" | null;
  };
};

type ListRow = {
  item_id: string;
  connector_id: string;
  account_label: string;
  from_address: string | null;
  from_name: string | null;
  subject: string;
  summary: string | null;
  received_at: Date;
  folder: MailFolder;
  is_read: boolean;
  is_starred: boolean;
  handled_at: Date | null;
  attachment_count: number;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  triage_status: MailListItem["triage"]["status"];
  type: MailType | null;
  urgency: number | null;
  due_on: string | null;
  needs_reply: boolean | null;
  method: MailListItem["triage"]["method"];
  known_sender: boolean;
};

const LIST_SELECT = `
  SELECT m.item_id, m.connector_id, c.label AS account_label, m.from_address, m.from_name, m.subject, i.summary, m.received_at,
         m.folder, m.is_read, m.is_starred, m.handled_at, jsonb_array_length(m.attachments)::int AS attachment_count,
         i.context_id, ctx.label AS context_label, ctx.color AS context_color,
         t.status AS triage_status, t.type, t.urgency, t.due_on, t.needs_reply, t.method,
         EXISTS (SELECT 1 FROM crm_emails ce WHERE ce.email = lower(m.from_address)) AS known_sender
    FROM mail_messages m
    JOIN items i ON i.id = m.item_id
    JOIN connectors c ON c.id = m.connector_id
    JOIN mail_triage t ON t.item_id = m.item_id
    LEFT JOIN contexts ctx ON ctx.id = i.context_id`;

function toListItem(r: ListRow): MailListItem {
  return {
    itemId: r.item_id,
    connectorId: r.connector_id,
    accountLabel: r.account_label,
    from: r.from_address ? { name: r.from_name, address: r.from_address } : null,
    subject: r.subject,
    summary: r.summary,
    receivedAt: r.received_at,
    folder: r.folder,
    isRead: r.is_read,
    isStarred: r.is_starred,
    handled: r.handled_at !== null,
    hasAttachments: r.attachment_count > 0,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    knownSender: r.known_sender,
    triage: { status: r.triage_status, type: r.type, urgency: r.urgency, dueOn: r.due_on, needsReply: r.needs_reply, method: r.method },
  };
}

export async function listMails(db: Queryable, query: z.input<typeof mailListQuerySchema>): Promise<MailListItem[]> {
  const q = mailListQuerySchema.parse(query);
  // « À traiter » : les personnes du carnet d'abord (demande d'Alex du 17/12), puis les plus urgents ; ailleurs, les plus récents.
  const order =
    q.view === "a-traiter"
      ? `ORDER BY known_sender DESC, coalesce(t.urgency, 2) DESC, t.due_on NULLS LAST, m.received_at DESC`
      : `ORDER BY m.received_at DESC`;
  const rows = await db.query<ListRow>(
    `${LIST_SELECT}
      WHERE i.archived_at IS NULL AND ${VIEW_FILTERS[q.view]}
        AND ($1::text IS NULL OR m.connector_id = $1)
        AND ($2::text IS NULL OR i.context_id = $2)
        AND ($3::text IS NULL OR m.body_search @@ websearch_to_tsquery('sylas_fr', $3) OR i.search_vector @@ websearch_to_tsquery('sylas_fr', $3)
             OR m.from_address ILIKE '%' || $3 || '%' OR m.from_name ILIKE '%' || $3 || '%')
        AND ($4::timestamptz IS NULL OR m.received_at < $4)
      ${order}
      LIMIT $5`,
    [q.connectorId ?? null, q.contextId ?? null, q.q ?? null, q.before ?? null, q.limit],
  );
  return rows.rows.map(toListItem);
}

/** Nombre de mails par vue (onglets), pour les vues qui comptent. */
export async function countMailViews(db: Queryable): Promise<Record<"a-traiter" | "boite", number>> {
  const row = (
    await db.query<{ todo: number; inbox: number }>(
      `SELECT count(*) FILTER (WHERE ${VIEW_FILTERS["a-traiter"]})::int AS todo, count(*) FILTER (WHERE ${VIEW_FILTERS.boite})::int AS inbox
         FROM mail_messages m JOIN mail_triage t ON t.item_id = m.item_id JOIN items i ON i.id = m.item_id
        WHERE i.archived_at IS NULL AND m.folder = 'inbox' AND m.handled_at IS NULL`,
    )
  ).rows[0]!;
  return { "a-traiter": row.todo, boite: row.inbox };
}

/** Mails les plus urgents à traiter (cockpit). */
export async function topMails(db: Queryable, limit = 4): Promise<MailListItem[]> {
  return listMails(db, { view: "a-traiter", limit });
}

export type MailDetail = MailListItem & {
  to: MailAddress[];
  cc: MailAddress[];
  replyTo: MailAddress[];
  sentAt: Date | null;
  bodyText: string | null;
  bodyHtml: string | null;
  attachments: MailAttachment[];
  listUnsubscribe: string | null;
  removedRemotely: boolean;
  accountAddress: string;
  provider: "google" | "microsoft";
  triageDetail: {
    summary: string | null;
    dueReason: string | null;
    skipReason: string | null;
    lastError: string | null;
    model: string | null;
    promptVersion: string | null;
    correctedAt: Date | null;
    extracted: { parcel?: unknown; appRequest?: unknown };
  };
};

export async function getMailDetail(db: Queryable, itemId: string): Promise<MailDetail | null> {
  if (!z.uuid().safeParse(itemId).success) return null;
  const row = (
    await db.query<
      ListRow & {
        to_addresses: MailAddress[];
        cc_addresses: MailAddress[];
        reply_to: MailAddress[];
        sent_at: Date | null;
        body_text: string | null;
        body_html: string | null;
        attachments: MailAttachment[];
        list_unsubscribe: string | null;
        removed_remotely_at: Date | null;
        account_address: string;
        provider: "google" | "microsoft";
        triage_summary: string | null;
        due_reason: string | null;
        skip_reason: string | null;
        last_error: string | null;
        model: string | null;
        prompt_version: string | null;
        corrected_at: Date | null;
        extracted: { parcel?: unknown; appRequest?: unknown };
      }
    >(
      `SELECT m.item_id, m.connector_id, c.label AS account_label, m.from_address, m.from_name, m.subject, i.summary, m.received_at,
              m.folder, m.is_read, m.is_starred, m.handled_at, jsonb_array_length(m.attachments)::int AS attachment_count,
              i.context_id, ctx.label AS context_label, ctx.color AS context_color,
              t.status AS triage_status, t.type, t.urgency, t.due_on, t.needs_reply, t.method,
              m.to_addresses, m.cc_addresses, m.reply_to, m.sent_at, m.body_text, m.body_html, m.attachments, m.list_unsubscribe,
              m.removed_remotely_at, c.config->>'address' AS account_address, c.config->>'provider' AS provider,
              t.summary AS triage_summary, t.due_reason, t.skip_reason, t.last_error, t.model, t.prompt_version, t.corrected_at, t.extracted
         FROM mail_messages m
         JOIN items i ON i.id = m.item_id
         JOIN connectors c ON c.id = m.connector_id
         JOIN mail_triage t ON t.item_id = m.item_id
         LEFT JOIN contexts ctx ON ctx.id = i.context_id
        WHERE m.item_id = $1`,
      [itemId],
    )
  ).rows[0];
  if (!row) return null;
  return {
    ...toListItem(row),
    to: row.to_addresses,
    cc: row.cc_addresses,
    replyTo: row.reply_to,
    sentAt: row.sent_at,
    bodyText: row.body_text,
    bodyHtml: row.body_html,
    attachments: row.attachments,
    listUnsubscribe: row.list_unsubscribe,
    removedRemotely: row.removed_remotely_at !== null,
    accountAddress: row.account_address,
    provider: row.provider,
    triageDetail: {
      summary: row.triage_summary,
      dueReason: row.due_reason,
      skipReason: row.skip_reason,
      lastError: row.last_error,
      model: row.model,
      promptVersion: row.prompt_version,
      correctedAt: row.corrected_at,
      extracted: row.extracted,
    },
  };
}

/** Marque un mail traité (ou le remet à traiter) dans SYLAS, sans toucher la boîte du fournisseur. */
export async function setMailHandled(db: Queryable, itemId: string, handled: boolean, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(itemId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE mail_messages SET handled_at = CASE WHEN $2 THEN coalesce(handled_at, now()) ELSE NULL END WHERE item_id = $1`,
      [itemId, handled],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "item.updated", actor, itemId, payload: { fields: ["handled"] } });
  });
}

export type MailAccount = {
  id: string;
  label: string;
  provider: "google" | "microsoft";
  address: string;
  contextId: string | null;
  enabled: boolean;
  status: "never" | "ok" | "error" | "needs_auth";
  lastSuccessAt: Date | null;
  lastError: string | null;
  triage: boolean;
  archiveSinceMonths: number | null;
  messages: number;
};

export async function listMailAccounts(db: Queryable): Promise<MailAccount[]> {
  const rows = await db.query<{
    id: string;
    label: string;
    config: {
      provider: "google" | "microsoft";
      address: string;
      triage?: boolean;
      archiveSinceMonths?: number | null;
    };
    context_id: string | null;
    enabled: boolean;
    status: MailAccount["status"];
    last_success_at: Date | null;
    last_error: string | null;
    messages: number;
  }>(
    `SELECT c.id, c.label, c.config, c.context_id, c.enabled, c.status, c.last_success_at, c.last_error,
            (SELECT count(*)::int FROM mail_messages m WHERE m.connector_id = c.id) AS messages
       FROM connectors c WHERE c.kind IN ('gmail', 'outlook-graph') ORDER BY c.label`,
  );
  return rows.rows.map((r) => ({
    id: r.id,
    label: r.label,
    provider: r.config.provider,
    address: r.config.address,
    contextId: r.context_id,
    enabled: r.enabled,
    status: r.status,
    lastSuccessAt: r.last_success_at,
    lastError: r.last_error,
    triage: r.config.triage ?? true,
    archiveSinceMonths: r.config.archiveSinceMonths ?? null,
    messages: r.messages,
  }));
}

/**
 * Les mails à traiter dont l'échéance tombe ce jour-là (plan unique 10, fil de la journée), sans ceux
 * qu'une tâche reprend déjà (« créé depuis » ce mail) : la tâche est dans le fil, pas deux fois.
 */
export async function mailsDueOn(db: Queryable, day: string): Promise<MailListItem[]> {
  const due = (await listMails(db, { view: "a-traiter", limit: 100 })).filter((m) => m.triage.dueOn === day);
  if (!due.length) return [];
  const linked = await db.query<{ id: string }>(
    `SELECT l.to_item_id AS id FROM item_links l JOIN items t ON t.id = l.from_item_id AND t.kind = 'task' AND t.archived_at IS NULL
      WHERE l.relation = 'created_from' AND l.to_item_id = ANY($1::uuid[])`,
    [due.map((m) => m.itemId)],
  );
  const taken = new Set(linked.rows.map((r) => r.id));
  return due.filter((m) => !taken.has(m.itemId));
}
