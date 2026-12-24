import { z } from "zod";
import type { Queryable } from "../../lib/db";
import { TRIAGE_CATEGORY } from "./categories";
import { getMailDetail, type MailDetail } from "./inbox";
import type { MailAddress, MailFolder, MailType } from "./message";

/**
 * Les mails par conversation (Communication V7, M5 et M6) : une ligne par fil, regroupé par compte et par
 * identifiant de fil du fournisseur — jamais par l'objet seul —, et le fil complet pour le lecteur à droite.
 * Les vues sont transversales : un même mail peut être dans la Boîte, un projet et « Factures » sans copie, et
 * changer de vue ne déplace rien chez le fournisseur.
 */
export const CONVERSATION_VIEWS = [
  "important",
  "boite",
  "a-traiter",
  "envoyes",
  "brouillons",
  "suivis",
  "en-attente",
  "archives",
  "indesirables",
  "corbeille",
  "tout",
] as const;
export type ConversationView = (typeof CONVERSATION_VIEWS)[number];

export const CONVERSATION_VIEW_LABELS: Record<ConversationView, string> = {
  important: "Important",
  boite: "Boîte de réception",
  "a-traiter": "À traiter",
  envoyes: "Envoyés",
  brouillons: "Brouillons",
  suivis: "En attente de réponse",
  "en-attente": "En attente",
  archives: "Archives",
  indesirables: "Indésirables",
  corbeille: "Corbeille",
  tout: "Tous les mails",
};

/** Les quatre anciennes vues deviennent des catégories (mêmes mails) ; leurs adresses restent valables. */
export const LEGACY_VIEW_CATEGORY: Record<string, string> = {
  factures: "factures",
  billets: "billets-reservations",
  commandes: "commandes-colis",
  newsletters: "newsletters",
};

/**
 * Conversation en attente (V7 M6) : jusqu'à l'instant choisi, sauf si un nouveau mail est arrivé depuis la mise en
 * attente — une réponse ne reste jamais cachée.
 */
export const SNOOZED = `EXISTS (SELECT 1 FROM mail_snoozes sz WHERE sz.connector_id = m.connector_id AND sz.thread_key = coalesce(m.thread_id, m.provider_id)
                   AND sz.until > now()
                   AND NOT EXISTS (SELECT 1 FROM mail_messages nw WHERE nw.connector_id = sz.connector_id
                                     AND coalesce(nw.thread_id, nw.provider_id) = sz.thread_key AND nw.folder <> 'sent'
                                     AND nw.received_at > sz.created_at))`;

const VIEW_FILTERS: Record<ConversationView, string> = {
  // Seule une étoile posée à la main (ou une proposition validée, qui la pose) fait entrer dans Important.
  important: `m.is_starred AND m.folder NOT IN ('spam', 'trash')`,
  // Newsletters et promotions écartées de la boîte, sauf d'un expéditeur favori ; elles restent dans leurs catégories.
  boite: `m.folder = 'inbox' AND m.handled_at IS NULL AND NOT ${SNOOZED}
          AND (coalesce(t.type, '') <> 'newsletter' OR EXISTS (SELECT 1 FROM crm_emails fe JOIN crm_people fp ON fp.item_id = fe.person_item_id
                                                                 WHERE fe.email = lower(m.from_address) AND fp.favorite_at IS NOT NULL))
          AND NOT EXISTS (SELECT 1 FROM mail_categories pc WHERE pc.mail_item_id = m.item_id AND pc.category_id = 'promotions'
                            AND pc.validation = 'validated')`,
  "a-traiter": `m.folder = 'inbox' AND m.handled_at IS NULL AND coalesce(t.type, '') <> 'newsletter' AND NOT ${SNOOZED}
                AND (t.type = 'action' OR t.needs_reply OR t.due_on IS NOT NULL OR t.urgency >= 3 OR t.status IN ('pending', 'failed'))`,
  envoyes: `m.folder = 'sent'`,
  brouillons: `EXISTS (SELECT 1 FROM mail_drafts d WHERE d.mail_item_id = m.item_id AND d.status IN ('draft', 'failed'))`,
  // Les fils dont Alex attend une réponse (étape 10A) ; l'écran montre leurs suivis, pas des lignes de mails.
  suivis: `EXISTS (SELECT 1 FROM mail_followups fu JOIN tasks ft ON ft.item_id = fu.task_item_id AND ft.status NOT IN ('done', 'cancelled')
                    WHERE fu.status <> 'closed' AND fu.connector_id = m.connector_id AND fu.thread_key = coalesce(m.thread_id, m.provider_id))`,
  "en-attente": `m.folder NOT IN ('spam', 'trash') AND ${SNOOZED}`,
  archives: `m.folder = 'archive'`,
  indesirables: `m.folder = 'spam'`,
  corbeille: `m.folder = 'trash'`,
  tout: `m.folder NOT IN ('spam', 'trash')`,
};

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const conversationQuery = z.object({
  view: z.enum(CONVERSATION_VIEWS).default("boite"),
  connectorId: slug.optional(),
  /** Un projet existant (identifiant de casquette) : la page vérifie qu'il en est un. */
  projectId: slug.optional(),
  categoryId: slug.optional(),
  q: z.string().trim().min(1).max(200).optional(),
  segment: z.enum(["tous", "lus", "non-lus"]).default("tous"),
  /** Le fil ouvert reste dans « Non lus » même devenu lu, jusqu'au changement de sélection. */
  keepMailId: z.uuid().optional(),
  limit: z.number().int().min(1).max(500).default(60),
});

export type ConversationRow = {
  /** Le dernier mail de la vue dans ce fil : c'est lui qu'ouvre la ligne. */
  mailId: string;
  connectorId: string;
  accountLabel: string;
  from: MailAddress | null;
  to: MailAddress[];
  subject: string;
  snippet: string;
  summary: string | null;
  receivedAt: Date;
  folder: MailFolder;
  messages: number;
  unread: number;
  starred: boolean;
  hasAttachments: boolean;
  project: { id: string; label: string; color: string | null } | null;
  type: MailType | null;
  /** Les mails du fil (dans la vue) étoilés et non lus : les gestes de la ligne portent sur eux. */
  starredIds: string[];
  unreadIds: string[];
  inboxIds: string[];
  /** Échéance relevée par le tri (une facture ouvre sa fenêtre d'échéance). */
  dueOn: string | null;
  /** Le mail porte un en-tête de désabonnement (jamais proposé dans les Indésirables). */
  canUnsubscribe: boolean;
  /** L'expéditeur est dans le carnet (demande du 17/12). */
  knownSender: boolean;
  /** Tous les mails du fil dans la vue : la corbeille, la restauration et la mise en attente portent sur eux. */
  mailIds: string[];
  /** En attente jusqu'à cet instant (à venir), ou revenue de l'attente (passé) et pas encore relue. */
  snooze: { until: Date; back: boolean } | null;
};

type Row = {
  item_id: string;
  connector_id: string;
  account_label: string;
  from_address: string | null;
  from_name: string | null;
  to_addresses: MailAddress[];
  subject: string;
  snippet: string;
  summary: string | null;
  received_at: Date;
  folder: MailFolder;
  messages: number;
  unread: number;
  starred: boolean;
  attachments: boolean;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  type: MailType | null;
  starred_ids: string[];
  unread_ids: string[];
  inbox_ids: string[];
  due_on: string | null;
  known_sender: boolean;
  can_unsubscribe: boolean;
  snoozed_until: Date | null;
  mail_ids: string[];
};

/** Condition d'appartenance à une catégorie : classement validé, ou type du tri que personne n'a écarté. */
function categoryCondition(param: string): string {
  return `(EXISTS (SELECT 1 FROM mail_categories mc WHERE mc.mail_item_id = m.item_id AND mc.category_id = ${param} AND mc.validation = 'validated')
           OR (t.type = (CASE ${param} ${Object.entries(TRIAGE_CATEGORY)
             .map(([c, t]) => `WHEN '${c}' THEN '${t}'`)
             .join(" ")} END)
               AND NOT EXISTS (SELECT 1 FROM mail_categories mr WHERE mr.mail_item_id = m.item_id AND mr.category_id = ${param}
                                 AND mr.validation = 'rejected')))`;
}

/**
 * Masque les codes temporaires dans un aperçu (M5) : un mail de connexion ou de vérification ne montre pas son
 * code dans la liste. Le lecteur, lui, affiche le mail tel qu'il est.
 */
export function maskCodes(text: string, context = text): string {
  if (!/(code|otp|v[ée]rification|connexion|login|2fa|mot de passe|password|passcode|token)/i.test(context)) return text;
  return text.replace(/\b\d(?:[ -]?\d){3,7}\b/g, "••••••");
}

export async function listConversations(
  db: Queryable,
  input: z.input<typeof conversationQuery>,
): Promise<{ rows: ConversationRow[]; total: number }> {
  const q = conversationQuery.parse(input);
  // Une catégorie ou un projet se lisent dans tous les dossiers sauf indésirables et corbeille.
  const base = q.categoryId || q.projectId ? `m.folder NOT IN ('spam', 'trash')` : VIEW_FILTERS[q.view];
  const segment = q.segment === "lus" ? "WHERE c.unread = 0" : q.segment === "non-lus" ? "WHERE c.unread > 0 OR c.keep" : "";
  const rows = (
    await db.query<Row & { total: number }>(
      `WITH hits AS (
         SELECT m.item_id, m.connector_id, coalesce(m.thread_id, m.provider_id) AS conv, m.received_at, m.is_read, m.is_starred, m.folder,
                jsonb_array_length(m.attachments) > 0 AS has_attachments
           FROM mail_messages m
           JOIN items i ON i.id = m.item_id
           LEFT JOIN mail_triage t ON t.item_id = m.item_id
          WHERE i.archived_at IS NULL AND ${base}
            AND ($1::text IS NULL OR m.connector_id = $1)
            AND ($2::text IS NULL OR i.context_id = $2)
            AND ($3::text IS NULL OR ${categoryCondition("$3")})
            AND ($4::text IS NULL OR m.body_search @@ websearch_to_tsquery('sylas_fr', $4) OR i.search_vector @@ websearch_to_tsquery('sylas_fr', $4)
                 OR m.from_address ILIKE '%' || $4 || '%' OR m.from_name ILIKE '%' || $4 || '%' OR m.subject ILIKE '%' || $4 || '%')
       ),
       c AS (
         SELECT DISTINCT ON (h.connector_id, h.conv) h.item_id, h.connector_id, h.conv,
                count(*) FILTER (WHERE NOT h.is_read) OVER w AS unread,
                bool_or(h.is_starred) OVER w AS starred,
                bool_or(h.has_attachments) OVER w AS attachments,
                bool_or(h.item_id = $5::uuid) OVER w AS keep,
                coalesce(array_agg(h.item_id) FILTER (WHERE h.is_starred) OVER w, '{}') AS starred_ids,
                coalesce(array_agg(h.item_id) FILTER (WHERE NOT h.is_read) OVER w, '{}') AS unread_ids,
                coalesce(array_agg(h.item_id) FILTER (WHERE h.folder = 'inbox') OVER w, '{}') AS inbox_ids,
                array_agg(h.item_id) OVER w AS mail_ids
           FROM hits h
         WINDOW w AS (PARTITION BY h.connector_id, h.conv)
          ORDER BY h.connector_id, h.conv, h.received_at DESC, h.item_id DESC
       ),
       picked AS (SELECT * FROM c ${segment})
       SELECT m.item_id, m.connector_id, a.label AS account_label, m.from_address, m.from_name, m.to_addresses, m.subject, m.snippet,
              i.summary, m.received_at, m.folder, p.unread::int, p.starred, p.attachments, p.starred_ids, p.unread_ids, p.inbox_ids,
              (SELECT count(*)::int FROM mail_messages x WHERE x.connector_id = p.connector_id
                  AND coalesce(x.thread_id, x.provider_id) = p.conv AND x.folder NOT IN ('spam', 'trash')) AS messages,
              i.context_id, ctx.label AS context_label, ctx.color AS context_color, t.type, t.due_on::text AS due_on,
              EXISTS (SELECT 1 FROM crm_emails ce WHERE ce.email = lower(m.from_address)) AS known_sender,
              (m.list_unsubscribe IS NOT NULL AND m.folder NOT IN ('spam', 'sent')) AS can_unsubscribe,
              (SELECT sz.until FROM mail_snoozes sz WHERE sz.connector_id = p.connector_id AND sz.thread_key = p.conv) AS snoozed_until,
              p.mail_ids,
              count(*) OVER ()::int AS total
         FROM picked p
         JOIN mail_messages m ON m.item_id = p.item_id
         JOIN items i ON i.id = m.item_id
         JOIN connectors a ON a.id = m.connector_id
         LEFT JOIN mail_triage t ON t.item_id = m.item_id
         LEFT JOIN contexts ctx ON ctx.id = i.context_id
        ORDER BY m.received_at DESC, m.item_id DESC
        LIMIT $6`,
      [q.connectorId ?? null, q.projectId ?? null, q.categoryId ?? null, q.q ?? null, q.keepMailId ?? null, q.limit],
    )
  ).rows;
  return {
    total: rows[0]?.total ?? 0,
    rows: rows.map((r) => ({
      mailId: r.item_id,
      connectorId: r.connector_id,
      accountLabel: r.account_label,
      from: r.from_address ? { name: r.from_name, address: r.from_address } : null,
      to: r.to_addresses,
      subject: r.subject,
      snippet: maskCodes(r.snippet, `${r.subject} ${r.snippet}`),
      summary: r.summary,
      receivedAt: r.received_at,
      folder: r.folder,
      messages: Math.max(r.messages, 1),
      unread: r.unread,
      starred: r.starred,
      hasAttachments: r.attachments,
      project: r.context_id ? { id: r.context_id, label: r.context_label ?? r.context_id, color: r.context_color } : null,
      type: r.type,
      starredIds: r.starred_ids,
      unreadIds: r.unread_ids,
      inboxIds: r.inbox_ids,
      dueOn: r.due_on,
      knownSender: r.known_sender,
      canUnsubscribe: r.can_unsubscribe,
      mailIds: r.mail_ids,
      snooze: r.snoozed_until ? { until: r.snoozed_until, back: r.snoozed_until.getTime() <= Date.now() } : null,
    })),
  };
}

/** Compteurs du menu : conversations importantes et non lues de la boîte (mêmes règles que les vues). */
export async function conversationCounts(
  db: Queryable,
  connectorId?: string,
): Promise<{ important: number; boite: number; aTraiter: number }> {
  const count = async (view: ConversationView, unreadOnly: boolean) =>
    (
      await db.query<{ n: number }>(
        `SELECT count(DISTINCT (m.connector_id, coalesce(m.thread_id, m.provider_id)))::int AS n
           FROM mail_messages m JOIN items i ON i.id = m.item_id LEFT JOIN mail_triage t ON t.item_id = m.item_id
          WHERE i.archived_at IS NULL AND ${VIEW_FILTERS[view]} AND ($1::text IS NULL OR m.connector_id = $1)
            ${unreadOnly ? "AND NOT m.is_read" : ""}`,
        [connectorId ?? null],
      )
    ).rows[0]!.n;
  const [important, boite, aTraiter] = await Promise.all([count("important", false), count("boite", true), count("a-traiter", false)]);
  return { important, boite, aTraiter };
}

export type Conversation = {
  connectorId: string;
  subject: string;
  messages: MailDetail[];
  /** Messages plus anciens du fil qui ne sont pas chargés (au-delà des 100 derniers) : une lacune se signale. */
  older: number;
};

/**
 * Le fil d'un mail, du plus ancien au plus récent, dans son compte. Les indésirables et la corbeille n'y
 * entrent que si le mail demandé y est lui-même.
 */
export async function getConversation(db: Queryable, mailId: string): Promise<Conversation | null> {
  if (!z.uuid().safeParse(mailId).success) return null;
  const anchor = (
    await db.query<{ connector_id: string; conv: string; folder: MailFolder; subject: string }>(
      `SELECT connector_id, coalesce(thread_id, provider_id) AS conv, folder, subject FROM mail_messages WHERE item_id = $1`,
      [mailId],
    )
  ).rows[0];
  if (!anchor) return null;
  const hidden = anchor.folder === "spam" || anchor.folder === "trash" ? "" : `AND m.folder NOT IN ('spam', 'trash')`;
  // Les 100 derniers, remis dans l'ordre chronologique.
  const found = (
    await db.query<{ item_id: string; total: number }>(
      `SELECT * FROM (
         SELECT m.item_id, count(*) OVER ()::int AS total, coalesce(m.sent_at, m.received_at) AS at, m.received_at AS r
           FROM mail_messages m JOIN items i ON i.id = m.item_id
          WHERE m.connector_id = $1 AND coalesce(m.thread_id, m.provider_id) = $2 AND i.archived_at IS NULL ${hidden}
          ORDER BY at DESC, r DESC, m.item_id DESC
          LIMIT 100) last
        ORDER BY at, r, item_id`,
      [anchor.connector_id, anchor.conv],
    )
  ).rows;
  const ids = found.map((r) => r.item_id);
  const messages = (await Promise.all(ids.map((id) => getMailDetail(db, id)))).filter((m): m is MailDetail => m !== null);
  return { connectorId: anchor.connector_id, subject: anchor.subject, messages, older: Math.max((found[0]?.total ?? 0) - found.length, 0) };
}

/**
 * Quels messages déplier à l'ouverture (M6) : la cible d'un lien direct, sinon tous les non-lus ; si tout est
 * lu, le plus récent. Les autres restent repliés.
 */
export function initiallyExpanded(messages: { itemId: string; isRead: boolean }[], target?: string): Set<string> {
  const open = new Set<string>();
  if (target && messages.some((m) => m.itemId === target)) open.add(target);
  for (const m of messages) if (!m.isRead) open.add(m.itemId);
  if (!open.size && messages.length) open.add(messages[messages.length - 1]!.itemId);
  return open;
}

/** Les catégories d'un mail telles que les vues les voient : classement validé, ou type du tri non écarté. */
export async function effectiveCategories(db: Queryable, mailId: string): Promise<string[]> {
  const rows = (
    await db.query<{ id: string }>(
      `SELECT c.id FROM communication_categories c
         JOIN mail_messages m ON m.item_id = $1
         LEFT JOIN mail_triage t ON t.item_id = m.item_id
        WHERE ${categoryCondition("c.id")}
        ORDER BY c.position`,
      [mailId],
    )
  ).rows;
  return rows.map((r) => r.id);
}
