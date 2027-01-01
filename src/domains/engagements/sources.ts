import { decryptField, sha256, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { isModuleEnabled } from "../../lib/modules/settings";
import { stripQuotedReply } from "../mail/html";
import { heardVoices } from "../messages/transcripts";

/**
 * Les textes relus pour repérer promesses et changements (Communication V7, étape 12C) : messages et mails récents déjà
 * dans SYLAS. Jamais une conversation privée ou exclue, un module coupé, un indésirable ni la corbeille.
 */
export type SourceRef = { type: "mail" | "message"; id: string };
export type SourceText = {
  ref: SourceRef;
  mine: boolean;
  at: Date;
  text: string;
  /** « Mails » ou la plateforme ; « … · vocal » quand le texte vient d'une transcription. */
  place: string;
  href: string;
  /** La conversation d'où vient le texte : un fil de messagerie, ou un fil de mails. */
  thread: string;
  threadTitle: string;
  group: boolean;
  sortKey: string;
  personId: string | null;
  /** Avec qui : la personne d'une conversation directe ou d'un mail, le nom du groupe, ou l'auteur dans un groupe. */
  who: string;
  contextId: string | null;
};

export const WINDOW_DAYS = 45;
export const MESSAGE_LIMIT = 3_000;
const MAIL_LIMIT = 800;

export const sentenceHash = (text: string) => sha256(text);

/** La fiche d'une adresse, seulement quand une seule fiche vivante la porte. */
const PERSON_OF = (address: string) => `(SELECT min(e.person_item_id::text)::uuid FROM crm_emails e
    JOIN crm_people p ON p.item_id = e.person_item_id AND p.merged_into IS NULL
    JOIN items pi ON pi.id = p.item_id AND pi.archived_at IS NULL
   WHERE e.email = lower(${address}) HAVING count(DISTINCT e.person_item_id) = 1)`;

export async function messageTexts(
  db: Queryable,
  keys: Keyring,
  options: { since: Date; threadId?: string },
): Promise<{ texts: SourceText[]; partial: boolean }> {
  if (!(await isModuleEnabled(db, "messages"))) return { texts: [], partial: false };
  const rows = (
    await db.query<{
      id: string;
      thread_id: string;
      content: string;
      direction: "in" | "out";
      sent_at: Date;
      sort_key: string;
      title: string | null;
      kind: "direct" | "group" | "channel";
      platform: string;
      person_id: string | null;
      person: string | null;
      context_id: string | null;
    }>(
      // Un canal bavard ne prend pas la place des conversations : ses messages passent après, s'il en reste (18A).
      `SELECT * FROM (SELECT e.id, e.thread_id, e.content_encrypted AS content, e.direction, e.sent_at, e.sort_key, t.title_encrypted AS title, t.kind,
              a.platform, t.person_id, pi.title AS person, t.context_id
         FROM message_entries e JOIN message_threads t ON t.id = e.thread_id JOIN message_accounts a ON a.id = t.account_id
         LEFT JOIN items pi ON pi.id = t.person_id AND pi.archived_at IS NULL
        WHERE e.deleted_at IS NULL AND e.kind IN ('text', 'media') AND t.excluded_at IS NULL AND NOT t.private_mode AND t.muted_at IS NULL
          AND e.sent_at > $1 AND ($2::uuid IS NULL OR e.thread_id = $2)
        ORDER BY t.kind = 'channel', e.sent_at DESC, e.sort_key DESC LIMIT ${MESSAGE_LIMIT}) x ORDER BY x.sent_at DESC, x.sort_key DESC`,
      [options.since, options.threadId ?? null],
    )
  ).rows;
  const heard = await heardVoices(
    db,
    keys,
    rows.map((r) => r.id),
  );
  const titles = new Map<string, string>();
  const texts = rows.flatMap((r): SourceText[] => {
    const content = JSON.parse(decryptField(keys, r.content, `message_entries/${r.id}`)) as { author: string | null; text: string };
    const spoken = content.text.trim() ? "" : (heard.get(r.id)?.text ?? "");
    const text = spoken || content.text;
    if (!text.trim()) return [];
    if (!titles.has(r.thread_id))
      titles.set(r.thread_id, r.title ? decryptField(keys, r.title, `message_threads/${r.thread_id}`) : (r.person ?? "Conversation"));
    const title = titles.get(r.thread_id)!;
    const direct = r.kind === "direct";
    const mine = r.direction === "out";
    return [
      {
        ref: { type: "message", id: r.id },
        mine,
        at: r.sent_at,
        text,
        place: spoken ? `${r.platform} · vocal` : r.platform,
        href: `/messages?fil=${r.thread_id}#bulle-${r.id}`,
        thread: r.thread_id,
        threadTitle: title,
        group: !direct,
        sortKey: r.sort_key,
        personId: direct ? r.person_id : null,
        who: direct ? (r.person ?? title) : mine ? title : (content.author ?? title),
        contextId: r.context_id,
      },
    ];
  });
  return { texts: texts.reverse(), partial: rows.length === MESSAGE_LIMIT };
}

/** Mails envoyés, et mails reçus d'une personne du carnet : une lettre d'information ne promet rien à Alex. */
async function mailTexts(db: Queryable, since: Date): Promise<{ texts: SourceText[]; partial: boolean }> {
  if (!(await isModuleEnabled(db, "mails"))) return { texts: [], partial: false };
  const rows = (
    await db.query<{
      id: string;
      folder: string;
      subject: string;
      body: string;
      at: Date;
      thread: string;
      person_id: string | null;
      person: string | null;
      name: string | null;
      address: string | null;
      context_id: string | null;
    }>(
      `SELECT x.*, pi.title AS person FROM (
         SELECT m.item_id AS id, m.folder, m.subject, left(m.body_text, 20000) AS body, coalesce(m.sent_at, m.received_at) AS at,
                m.connector_id || '/' || coalesce(m.thread_id, m.provider_id) AS thread, i.context_id,
                CASE WHEN m.folder = 'sent' THEN ${PERSON_OF("m.to_addresses->0->>'address'")} ELSE ${PERSON_OF("m.from_address")} END AS person_id,
                CASE WHEN m.folder = 'sent' THEN m.to_addresses->0->>'name' ELSE m.from_name END AS name,
                CASE WHEN m.folder = 'sent' THEN m.to_addresses->0->>'address' ELSE m.from_address END AS address
           FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
          WHERE m.removed_remotely_at IS NULL AND m.body_text <> '' AND NOT m.is_bulk
            AND m.folder NOT IN ('spam', 'trash', 'drafts') AND coalesce(m.sent_at, m.received_at) > $1) x
        LEFT JOIN items pi ON pi.id = x.person_id
       WHERE x.folder = 'sent' OR x.person_id IS NOT NULL
       ORDER BY x.at DESC LIMIT ${MAIL_LIMIT}`,
      [since],
    )
  ).rows;
  const texts = rows.map((r): SourceText => {
    const who = r.person ?? r.name ?? r.address ?? "Destinataire inconnu";
    return {
      ref: { type: "mail", id: r.id },
      mine: r.folder === "sent",
      at: r.at,
      text: stripQuotedReply(r.body),
      place: "Mails",
      href: `/mails/${r.id}`,
      thread: r.thread,
      threadTitle: r.subject.trim() || "(sans objet)",
      group: false,
      sortKey: r.at.toISOString(),
      personId: r.person_id,
      who,
      contextId: r.context_id,
    };
  });
  return { texts: texts.reverse(), partial: rows.length === MAIL_LIMIT };
}

/** Tous les textes de la période, du plus ancien au plus récent. */
export async function recentTexts(db: Queryable, keys: Keyring, now: Date): Promise<{ texts: SourceText[]; partial: boolean }> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const messages = await messageTexts(db, keys, { since });
  const mails = await mailTexts(db, since);
  return {
    texts: [...messages.texts, ...mails.texts].sort((a, b) => a.at.getTime() - b.at.getTime()),
    partial: messages.partial || mails.partial,
  };
}
