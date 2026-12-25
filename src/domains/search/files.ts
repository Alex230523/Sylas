import { inProjectSql } from "../messages/projects";
import { z } from "zod";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { isModuleEnabled } from "../../lib/modules/settings";
import { isImportableAttachment } from "../documents/format";
import type { ImportStatus } from "../documents/imports";
import { DOCUMENT_CONTEXT, openText } from "../documents/secure";
import { INSIGHT_CONTEXT } from "../documents/reading";
import { mediaFiles, type MediaFile } from "../messages/medias";
import { platforms } from "../messages/share-format";
import type { EntryMedia } from "../messages/threads";
import { FILE_KIND_IDS, fileKind, foldText, sameFileKey, type FileKind } from "./file-kinds";

/**
 * Recherche de fichiers (Communication V7, MSG9, étape 12B) : les pièces jointes des Mails et des Messages, et les
 * Documents, au même endroit. Lecture seule, sans IA et sans rien télécharger : on cherche dans ce que SYLAS connaît déjà
 * (nom, expéditeur, objet, texte du message, résumé d'un document).
 *
 * Mêmes droits que la recherche universelle : module coupé, conversation exclue ou privée, document d'identité ou de
 * santé, indésirables et corbeille n'entrent ni dans les résultats ni dans les nombres.
 */
export const FILE_PLACES = ["mails", "documents", ...platforms, "Slack"] as const;
export type FilePlace = (typeof FILE_PLACES)[number];

export const fileQuery = z.object({
  q: z.string().trim().max(200).default(""),
  /** Nom ou adresse de l'expéditeur ; « moi » : envoyé par Alex. */
  from: z.string().trim().max(200).default(""),
  since: z.iso.date().optional(),
  until: z.iso.date().optional(),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .optional(),
  kind: z.enum(FILE_KIND_IDS).optional(),
  place: z.enum(FILE_PLACES).optional(),
});

export type FileRef = {
  key: string;
  place: FilePlace;
  name: string | null;
  size: number | null;
  kind: FileKind;
  /** L'expéditeur, « Vous », ou le correspondant d'un document. */
  from: string | null;
  /** L'objet du mail, le nom de la conversation, le titre du document. */
  about: string | null;
  at: string;
  project: string | null;
  href: string;
  mail: {
    itemId: string;
    attachmentId: string;
    importable: boolean;
    state: { status: ImportStatus; documentId: string | null } | null;
  } | null;
  message: { entryId: string; index: number; media: EntryMedia; file: MediaFile | null } | null;
};
/** Un fichier, et tous les endroits où il est : la plus récente référence d'abord. */
export type FileGroup = { key: string; refs: FileRef[] };
export type FileSearch = { groups: FileGroup[]; total: number; notes: string[] };

const WINDOW = 5_000;
const MAX_GROUPS = 60;
type Query = z.infer<typeof fileQuery>;
type Found = { refs: (FileRef & { haystack: string })[]; partial: boolean };

const PERIOD = (column: string) =>
  `($1::date IS NULL OR ${column} >= ($1::date)::timestamp AT TIME ZONE 'Europe/Brussels')
   AND ($2::date IS NULL OR ${column} < ($2::date + 1)::timestamp AT TIME ZONE 'Europe/Brussels')`;
const period = (column: string, context: string) => `${PERIOD(column)} AND ($3::text IS NULL OR ${context} = $3)`;
const base = (q: Query) => [q.since ?? null, q.until ?? null, q.contextId ?? null];

async function fromMails(db: Queryable, q: Query): Promise<Found> {
  const rows = (
    await db.query<{
      id: string;
      subject: string;
      from_name: string | null;
      from_address: string | null;
      folder: string;
      received_at: Date;
      project: string | null;
      attachments: { id: string; filename: string; mimeType: string; size: number; inline: boolean }[];
      imports: Record<string, { status: ImportStatus; documentId: string | null }> | null;
    }>(
      `SELECT m.item_id AS id, m.subject, m.from_name, m.from_address, m.folder, m.received_at, x.label AS project, m.attachments,
              (SELECT jsonb_object_agg(s.attachment_id, jsonb_build_object('status', s.status, 'documentId', s.document_item_id)) FROM (
                 SELECT DISTINCT ON (d.attachment_id) d.attachment_id, d.status, d.document_item_id FROM document_imports d
                  WHERE d.mail_item_id = m.item_id ORDER BY d.attachment_id, d.created_at DESC) s) AS imports
         FROM mail_messages m JOIN items i ON i.id = m.item_id LEFT JOIN contexts x ON x.id = i.context_id
        WHERE i.archived_at IS NULL AND m.folder NOT IN ('spam', 'trash', 'drafts') AND jsonb_array_length(m.attachments) > 0
          AND ${period("m.received_at", "i.context_id")}
        ORDER BY m.received_at DESC LIMIT ${WINDOW}`,
      base(q),
    )
  ).rows;
  const refs = rows.flatMap((r) =>
    r.attachments
      // Une image dans le corps (logo d'une signature) n'est pas un fichier qu'on cherche.
      .filter((a) => !a.inline)
      .map((a) => ({
        key: `mail/${r.id}/${a.id}`,
        place: "mails" as const,
        name: a.filename || null,
        size: a.size > 0 ? a.size : null,
        kind: fileKind(a.mimeType, a.filename),
        from: r.folder === "sent" ? "Vous" : r.from_name || r.from_address,
        about: r.subject.trim() || "(sans objet)",
        at: r.received_at.toISOString(),
        project: r.project,
        href: `/mails/${r.id}`,
        mail: { itemId: r.id, attachmentId: a.id, importable: isImportableAttachment(a), state: r.imports?.[a.id] ?? null },
        message: null,
        haystack: `${a.filename} ${r.subject}`,
        sender: r.folder === "sent" ? "vous moi" : `${r.from_name ?? ""} ${r.from_address ?? ""}`,
      }))
      .filter((ref) => !q.from || foldText(ref.sender).includes(foldText(q.from)))
      .map(({ sender: _sender, ...ref }) => ref),
  );
  return { refs, partial: rows.length === WINDOW };
}

async function fromMessages(db: Queryable, keys: Keyring, q: Query): Promise<Found> {
  const rows = (
    await db.query<{
      id: string;
      thread_id: string;
      content: string;
      direction: "in" | "out";
      sent_at: Date;
      title: string | null;
      platform: string;
      project: string | null;
    }>(
      `SELECT e.id, e.thread_id, e.content_encrypted AS content, e.direction, e.sent_at, t.title_encrypted AS title, a.platform, x.label AS project
         FROM message_entries e JOIN message_threads t ON t.id = e.thread_id JOIN message_accounts a ON a.id = t.account_id
         LEFT JOIN contexts x ON x.id = t.context_id
        WHERE e.kind = 'media' AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode
          AND ($4::text IS NULL OR a.platform = $4) AND ${PERIOD("e.sent_at")} AND ($3::text IS NULL OR ${inProjectSql("$3")})
        ORDER BY e.sent_at DESC LIMIT ${WINDOW}`,
      [...base(q), q.place ?? null],
    )
  ).rows;
  const refs = rows.flatMap((r) => {
    const content = JSON.parse(decryptField(keys, r.content, `message_entries/${r.id}`)) as {
      author: string | null;
      text: string;
      media: EntryMedia[];
    };
    const from = r.direction === "out" ? "Vous" : content.author;
    if (q.from && !foldText(r.direction === "out" ? "vous moi" : (from ?? "")).includes(foldText(q.from))) return [];
    const title = r.title ? decryptField(keys, r.title, `message_threads/${r.thread_id}`) : "Conversation";
    return content.media.map((media, index) => ({
      key: `message/${r.id}/${index}`,
      place: r.platform as FilePlace,
      name: media.name ?? null,
      size: media.size || null,
      kind: fileKind(media.mime, media.name ?? "", media.type),
      from,
      about: title,
      at: r.sent_at.toISOString(),
      project: r.project,
      href: `/messages?fil=${r.thread_id}#bulle-${r.id}`,
      mail: null,
      message: { entryId: r.id, index, media, file: null },
      haystack: `${media.name ?? ""} ${content.text} ${title}`,
    }));
  });
  return { refs, partial: rows.length === WINDOW };
}

async function fromDocuments(db: Queryable, keys: Keyring, q: Query): Promise<Found> {
  const rows = (
    await db.query<{
      id: string;
      title: string;
      title_enc: string | null;
      name_enc: string | null;
      mime: string | null;
      size: number | null;
      correspondent: string | null;
      at: Date;
      project: string | null;
      summary_enc: string | null;
    }>(
      `SELECT d.item_id AS id, i.title, d.title_enc, d.file_name_enc AS name_enc, d.mime_type AS mime, d.size_bytes AS size, d.correspondent,
              coalesce(d.document_date::timestamp AT TIME ZONE 'Europe/Brussels', i.created_at) AS at, x.label AS project, s.summary_enc
         FROM documents d JOIN items i ON i.id = d.item_id LEFT JOIN contexts x ON x.id = i.context_id
         LEFT JOIN document_insights s ON s.document_item_id = d.item_id
        WHERE i.archived_at IS NULL AND d.category NOT IN ('identite', 'sante')
          AND ${period("coalesce(d.document_date::timestamp AT TIME ZONE 'Europe/Brussels', i.created_at)", "i.context_id")}
        ORDER BY at DESC LIMIT ${WINDOW}`,
      base(q),
    )
  ).rows;
  const refs = rows
    .filter((r) => !q.from || foldText(r.correspondent ?? "").includes(foldText(q.from)))
    .map((r) => {
      const title = openText(keys, r.title_enc, DOCUMENT_CONTEXT.title(r.id)) ?? r.title;
      const name = openText(keys, r.name_enc, DOCUMENT_CONTEXT.fileName(r.id));
      return {
        key: `document/${r.id}`,
        place: "documents" as const,
        name: name ?? title,
        size: r.size,
        kind: fileKind(r.mime, name ?? ""),
        from: r.correspondent,
        about: title,
        at: r.at.toISOString(),
        project: r.project,
        href: `/documents/${r.id}`,
        mail: null,
        message: null,
        haystack: `${name ?? ""} ${title} ${r.correspondent ?? ""} ${openText(keys, r.summary_enc, INSIGHT_CONTEXT.summary(r.id)) ?? ""}`,
      };
    });
  return { refs, partial: rows.length === WINDOW };
}

export async function searchFiles(db: Queryable, keys: Keyring, input: z.input<typeof fileQuery>): Promise<FileSearch> {
  const q = fileQuery.parse(input);
  const sources = [
    { module: "mails", label: "Mails", wanted: !q.place || q.place === "mails", read: () => fromMails(db, q) },
    {
      module: "messages",
      label: "Messages",
      wanted: !q.place || (q.place !== "mails" && q.place !== "documents"),
      read: () => fromMessages(db, keys, q),
    },
    { module: "documents", label: "Documents", wanted: !q.place || q.place === "documents", read: () => fromDocuments(db, keys, q) },
  ];
  const notes: string[] = [];
  const words = foldText(q.q).split(/\s+/).filter(Boolean);
  const found: FileRef[] = [];
  for (const source of sources) {
    if (!source.wanted) continue;
    if (!(await isModuleEnabled(db, source.module))) {
      notes.push(`${source.label} : module coupé, rien n'y a été cherché.`);
      continue;
    }
    const { refs, partial } = await source.read();
    if (partial)
      notes.push(
        `${source.label} : seuls les ${WINDOW.toLocaleString("fr-BE")} éléments les plus récents ont été lus. Choisis une période pour aller plus loin.`,
      );
    for (const { haystack, ...ref } of refs) {
      if (q.kind && ref.kind !== q.kind) continue;
      const text = foldText(haystack);
      if (words.every((w) => text.includes(w))) found.push(ref);
    }
  }
  found.sort((a, b) => b.at.localeCompare(a.at));
  const groups = new Map<string, FileGroup>();
  for (const ref of found) {
    const key = sameFileKey(ref.name, ref.size) ?? ref.key;
    const group = groups.get(key);
    if (group) group.refs.push(ref);
    else groups.set(key, { key, refs: [ref] });
  }
  const shown = [...groups.values()].slice(0, MAX_GROUPS);
  const entries = shown.flatMap((g) => g.refs.flatMap((r) => (r.message ? [r.message.entryId] : [])));
  const files = await mediaFiles(db, [...new Set(entries)]);
  for (const g of shown)
    for (const r of g.refs) if (r.message) r.message.file = files.get(r.message.entryId)?.find((f) => f.index === r.message!.index) ?? null;
  return { groups: shown, total: groups.size, notes };
}
