import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem } from "../../lib/items/items";
import { addDays, isLocalDate, localDate, zonedTimeToInstant } from "../../lib/time";
import {
  CATEGORY_IDS,
  documentItemTitle,
  MAX_FILE_BYTES,
  safeFileName,
  sniffFileType,
  VAULT_ONLY,
  type Category,
  type FileType,
  type Storage,
} from "./format";
import { normalizeFolder } from "./folders";
import { noteEmploymentHint } from "./hints";
import { DOCUMENT_CONTEXT, openFile, openText, sealFile, sealText } from "./secure";

/**
 * Documents et admin (ADR 0025) : une fiche par document, qu'il soit dans le
 * COFFRE de SYLAS (fichier chiffré dans PostgreSQL : papiers d'identité,
 * documents de santé, et tout ce qu'Alex veut y mettre) ou dans PAPERLESS
 * (factures, contrats, garanties : SYLAS en garde la fiche, Paperless le fichier).
 *
 * Propre à SYLAS, quel que soit le rangement : la catégorie, la date
 * d'expiration et son rappel, le contexte, les liens vers d'autres éléments.
 *
 * Lire le contenu du coffre (fichier, nom de fichier, titre d'un document de
 * santé) demande une connexion récente : l'appelant passe `reveal` à vrai
 * seulement dans ce cas.
 */
export type DocumentRecord = {
  id: string;
  storage: Storage;
  category: Category;
  /** Titre de l'élément ; pour un document de santé : « Document médical », sauf si `reveal`. */
  title: string;
  /** Nom du fichier du coffre : seulement si `reveal`. */
  fileName: string | null;
  mimeType: FileType | null;
  sizeBytes: number | null;
  paperless: { connectorId: string; id: number; url: string | null } | null;
  correspondent: string | null;
  documentType: string | null;
  tags: string[];
  documentDate: string | null;
  expiresOn: string | null;
  remindDays: number;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  /** Sous-dossier dans le projet (29/12/2026) : un nom court, propre à SYLAS. */
  folder: string | null;
  createdAt: Date;
};

type Row = {
  item_id: string;
  storage: Storage;
  category: Category;
  title: string;
  title_enc: string | null;
  file_name_enc: string | null;
  mime_type: FileType | null;
  size_bytes: number | null;
  connector_id: string | null;
  paperless_id: number | null;
  paperless_public_url: string | null;
  correspondent: string | null;
  document_type: string | null;
  tags: string[];
  document_date: string | null;
  expires_on: string | null;
  remind_days: number;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  folder: string | null;
  created_at: Date;
  total?: number;
};

const COLUMNS = `d.item_id, d.storage, d.category, i.title, d.title_enc, d.file_name_enc, d.mime_type, d.size_bytes,
  d.connector_id, d.paperless_id, k.config->>'publicUrl' AS paperless_public_url,
  d.correspondent, d.document_type, d.tags, d.document_date, d.expires_on, d.remind_days,
  i.context_id, c.label AS context_label, c.color AS context_color, d.folder, i.created_at`;
const FROM = `
    FROM documents d
    JOIN items i ON i.id = d.item_id
    LEFT JOIN contexts c ON c.id = i.context_id
    LEFT JOIN connectors k ON k.id = d.connector_id`;
const SELECT = `SELECT ${COLUMNS} ${FROM}`;

/** Adresse de la fiche dans Paperless (si son adresse publique est connue). */
export function paperlessDocumentUrl(publicUrl: string | null, id: number): string | null {
  return publicUrl ? `${publicUrl.replace(/\/+$/, "")}/documents/${id}/details` : null;
}

function toRecord(row: Row, keyring: Keyring | null): DocumentRecord {
  const reveal = keyring !== null;
  return {
    id: row.item_id,
    storage: row.storage,
    category: row.category,
    title: reveal && row.title_enc ? openText(keyring, row.title_enc, DOCUMENT_CONTEXT.title(row.item_id))! : row.title,
    fileName: reveal ? openText(keyring, row.file_name_enc, DOCUMENT_CONTEXT.fileName(row.item_id)) : null,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    paperless:
      row.connector_id && row.paperless_id
        ? { connectorId: row.connector_id, id: row.paperless_id, url: paperlessDocumentUrl(row.paperless_public_url, row.paperless_id) }
        : null,
    correspondent: row.correspondent,
    documentType: row.document_type,
    tags: row.tags,
    documentDate: row.document_date,
    expiresOn: row.expires_on,
    remindDays: row.remind_days,
    contextId: row.context_id,
    contextLabel: row.context_label,
    contextColor: row.context_color,
    folder: row.folder,
    createdAt: row.created_at,
  };
}

export const documentFiltersSchema = z.object({
  q: z.string().trim().max(200).optional(),
  category: z.enum(CATEGORY_IDS).optional(),
  storage: z.enum(["vault", "paperless"]).optional(),
  /** Expirés ou à renouveler (dans leur délai de rappel). */
  expiring: z.boolean().optional(),
  /** Un projet ; « - » : les documents sans projet. */
  contextId: z.string().max(60).optional(),
  /** Un sous-dossier ; « - » : les documents sans sous-dossier. */
  folder: z.string().trim().max(60).optional(),
  page: z.number().int().min(1).max(1000).default(1),
});
export type DocumentFilters = z.input<typeof documentFiltersSchema>;
export const PAGE_SIZE = 50;

/** « 50 % » cherché tel quel, pas comme un joker. */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Liste des documents. `keyring` (connexion récente seulement) révèle le
 * titre des documents de santé et les noms de fichiers du coffre ; la
 * recherche, elle, ne porte jamais sur ce qui est chiffré.
 */
export async function listDocuments(
  db: Queryable,
  filters: DocumentFilters = {},
  keyring: Keyring | null = null,
  today = localDate(),
): Promise<{ documents: DocumentRecord[]; total: number }> {
  const f = documentFiltersSchema.parse(filters);
  const rows = await db.query<Row>(
    `SELECT ${COLUMNS}, count(*) OVER ()::int AS total ${FROM}
      WHERE i.archived_at IS NULL
        AND ($1::text IS NULL OR f_unaccent(lower(i.title)) LIKE f_unaccent(lower($1)) ESCAPE '\\'
             OR f_unaccent(lower(coalesce(d.correspondent, ''))) LIKE f_unaccent(lower($1)) ESCAPE '\\'
             OR EXISTS (SELECT 1 FROM unnest(d.tags) t WHERE f_unaccent(lower(t)) LIKE f_unaccent(lower($1)) ESCAPE '\\'))
        AND ($2::text IS NULL OR d.category = $2)
        AND ($3::text IS NULL OR d.storage = $3)
        AND (NOT $4 OR (d.expires_on IS NOT NULL AND d.expires_on <= $5::date + d.remind_days))
        AND ($6::text IS NULL OR ($6 = '-' AND i.context_id IS NULL) OR i.context_id = $6)
        AND ($8::text IS NULL OR ($8 = '-' AND d.folder IS NULL) OR d.folder = $8)
      ORDER BY ${f.expiring ? "d.expires_on," : ""} coalesce(d.document_date, i.created_at::date) DESC, i.created_at DESC
      LIMIT ${PAGE_SIZE} OFFSET $7`,
    [
      f.q ? likePattern(f.q) : null,
      f.category ?? null,
      f.storage ?? null,
      f.expiring ?? false,
      today,
      f.contextId ?? null,
      (f.page - 1) * PAGE_SIZE,
      f.folder || null,
    ],
  );
  return { documents: rows.rows.map((r) => toRecord(r, keyring)), total: rows.rows[0]?.total ?? 0 };
}

export async function getDocument(db: Queryable, id: string, keyring: Keyring | null = null): Promise<DocumentRecord | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<Row>(`${SELECT} WHERE d.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toRecord(row, keyring) : undefined;
}

/** Place prise par le coffre (Réglages › Documents). */
export type DocumentFolder = { contextId: string | null; contextLabel: string | null; folder: string | null; count: number };

/**
 * L'arborescence des documents : projet, puis sous-dossier, avec le nombre de documents. Sans projet et
 * sans sous-dossier comptent aussi (contextId ou folder à null) : on voit ce qui reste à ranger.
 */
export async function listFolders(db: Queryable): Promise<DocumentFolder[]> {
  return (
    await db.query<{ context_id: string | null; context_label: string | null; folder: string | null; count: number }>(
      `SELECT i.context_id, c.label AS context_label, d.folder, count(*)::int AS count
         FROM documents d JOIN items i ON i.id = d.item_id LEFT JOIN contexts c ON c.id = i.context_id
        WHERE i.archived_at IS NULL
        GROUP BY i.context_id, c.label, c.position, d.folder
        ORDER BY c.position NULLS LAST, c.label NULLS LAST, d.folder NULLS LAST`,
    )
  ).rows.map((r) => ({ contextId: r.context_id, contextLabel: r.context_label, folder: r.folder, count: r.count }));
}

/** Les noms de sous-dossiers déjà utilisés : proposés à la saisie, et donnés à Claude pour ranger au même endroit. */
export async function folderNames(db: Queryable): Promise<string[]> {
  return (
    await db.query<{ folder: string }>(
      `SELECT d.folder FROM documents d JOIN items i ON i.id = d.item_id
        WHERE i.archived_at IS NULL AND d.folder IS NOT NULL GROUP BY d.folder ORDER BY count(*) DESC, d.folder LIMIT 200`,
    )
  ).rows.map((r) => r.folder);
}

export async function vaultUsage(db: Queryable): Promise<{ count: number; bytes: number }> {
  const row = (
    await db.query<{ count: number; bytes: string | null }>(
      `SELECT count(*)::int AS count, sum(d.size_bytes)::bigint AS bytes
         FROM documents d JOIN items i ON i.id = d.item_id
        WHERE d.storage = 'vault' AND i.archived_at IS NULL`,
    )
  ).rows[0]!;
  return { count: row.count, bytes: Number(row.bytes ?? 0) };
}

/** Nombre de documents expirés ou à renouveler (cockpit). */
export async function countExpiringDocuments(db: Queryable, today = localDate()): Promise<{ expired: number; soon: number }> {
  const row = (
    await db.query<{ expired: number; soon: number }>(
      `SELECT count(*) FILTER (WHERE d.expires_on < $1::date)::int AS expired,
              count(*) FILTER (WHERE d.expires_on >= $1::date AND d.expires_on <= $1::date + d.remind_days)::int AS soon
         FROM documents d JOIN items i ON i.id = d.item_id
        WHERE i.archived_at IS NULL AND d.expires_on IS NOT NULL`,
      [today],
    )
  ).rows[0]!;
  return row;
}

/**
 * Documents dont le rappel d'expiration est arrivé (règle « Documents qui
 * expirent ») : le titre de l'élément seulement (générique pour la santé).
 */
export async function documentsToRenew(
  db: Queryable,
  today = localDate(),
): Promise<{ id: string; title: string; category: Category; expiresOn: string }[]> {
  const rows = await db.query<{ item_id: string; title: string; category: Category; expires_on: string }>(
    `SELECT d.item_id, i.title, d.category, d.expires_on
       FROM documents d JOIN items i ON i.id = d.item_id
      WHERE i.archived_at IS NULL AND d.expires_on IS NOT NULL AND d.expires_on <= $1::date + d.remind_days
      ORDER BY d.expires_on`,
    [today],
  );
  return rows.rows.map((r) => ({ id: r.item_id, title: r.title, category: r.category, expiresOn: r.expires_on }));
}

// ── Modification ──────────────────────────────────────────────────────────

const dateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const contextIdSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const documentPatchSchema = z
  .object({
    /** Coffre seulement : le titre d'un document Paperless se change dans Paperless. */
    title: z.string().trim().min(1).max(200),
    category: z.enum(CATEGORY_IDS),
    documentDate: dateSchema.nullable(),
    expiresOn: dateSchema.nullable(),
    remindDays: z.number().int().min(1).max(365),
    contextId: contextIdSchema.nullable(),
    /** Sous-dossier dans le projet : un nom court, sans barre ; null pour l'enlever. */
    folder: z
      .string()
      .max(200)
      .nullable()
      .transform((v) => normalizeFolder(v)),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export async function updateDocument(
  db: Queryable,
  keyring: Keyring,
  id: string,
  patch: z.input<typeof documentPatchSchema>,
  actor: Actor,
): Promise<DocumentRecord> {
  const data = documentPatchSchema.parse(patch);
  return withTransaction(db, async (client) => {
    const current = await getDocument(client, id, keyring);
    if (!current) throw new AppError("NOT_FOUND");
    const category = data.category ?? current.category;
    if (current.storage === "paperless") {
      if (data.title !== undefined && data.title !== current.title) {
        throw new AppError("INVALID_INPUT", "le titre d'un document Paperless se change dans Paperless");
      }
      if (VAULT_ONLY.includes(category)) {
        throw new AppError("INVALID_INPUT", "un papier d'identité ou un document de santé va dans le coffre, pas dans Paperless");
      }
    }
    const title = data.title ?? current.title;
    if (current.storage === "vault") {
      // Le vrai titre reste chiffré ; l'élément porte un titre générique pour un document de santé.
      await client.query(`UPDATE documents SET title_enc = $2 WHERE item_id = $1`, [
        id,
        sealText(keyring, title, DOCUMENT_CONTEXT.title(id)),
      ]);
    }
    await client.query(`UPDATE documents SET category = $2, document_date = $3, expires_on = $4, remind_days = $5 WHERE item_id = $1`, [
      id,
      category,
      data.documentDate === undefined ? current.documentDate : data.documentDate,
      data.expiresOn === undefined ? current.expiresOn : data.expiresOn,
      data.remindDays ?? current.remindDays,
    ]);
    if (data.folder !== undefined) await client.query(`UPDATE documents SET folder = $2 WHERE item_id = $1`, [id, data.folder]);
    await client.query(`UPDATE items SET title = $2, context_id = $3 WHERE id = $1`, [
      id,
      current.storage === "vault" ? documentItemTitle(title, category) : current.title,
      data.contextId === undefined ? current.contextId : data.contextId,
    ]);
    // Le journal dit quels champs ont changé, jamais leur valeur.
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: Object.keys(data) } });
    return (await getDocument(client, id, keyring))!;
  });
}

// ── Coffre ────────────────────────────────────────────────────────────────

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export const vaultInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.enum(CATEGORY_IDS),
  documentDate: dateSchema.nullish(),
  expiresOn: dateSchema.nullish(),
  remindDays: z.number().int().min(1).max(365).default(30),
  contextId: contextIdSchema.nullish(),
});

export type VaultFile = { name: string; bytes: Buffer };

/** Vérifie un fichier avant de le ranger : taille et type RÉEL (d'après ses octets). */
export function checkFile(bytes: Buffer): FileType {
  if (!bytes.length) throw new AppError("INVALID_INPUT", "le fichier est vide");
  if (bytes.length > MAX_FILE_BYTES) throw new AppError("INVALID_INPUT", "fichier trop lourd : 20 Mo au plus");
  const type = sniffFileType(bytes);
  if (!type) throw new AppError("INVALID_INPUT", "format non accepté : PDF, JPEG, PNG, WebP ou HEIC");
  return type;
}

/**
 * Range un fichier dans le coffre : fichier, nom de fichier et titre chiffrés,
 * chacun avec son contexte. Retourne l'identifiant du document.
 */
export async function storeInVault(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof vaultInputSchema>,
  file: VaultFile,
  actor: Actor,
  meta: Meta = {},
): Promise<string> {
  const data = vaultInputSchema.parse(input);
  const type = checkFile(file.bytes);
  if (data.expiresOn && data.documentDate && data.expiresOn < data.documentDate) {
    throw new AppError("INVALID_INPUT", "la date d'expiration doit venir après la date du document");
  }
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "document",
        title: documentItemTitle(data.title, data.category),
        contextId: data.contextId ?? null,
        occurredAt: data.documentDate ? zonedTimeToInstant(data.documentDate, "12:00") : null,
      },
      actor,
    );
    await client.query(
      `INSERT INTO documents (item_id, storage, category, title_enc, file_name_enc, mime_type, size_bytes, document_date, expires_on, remind_days)
       VALUES ($1, 'vault', $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        item.id,
        data.category,
        sealText(keyring, data.title, DOCUMENT_CONTEXT.title(item.id)),
        sealText(keyring, safeFileName(file.name, type), DOCUMENT_CONTEXT.fileName(item.id)),
        type,
        file.bytes.length,
        data.documentDate ?? null,
        data.expiresOn ?? null,
        data.remindDays,
      ],
    );
    await client.query(`INSERT INTO document_files (document_item_id, content_enc) VALUES ($1, $2)`, [
      item.id,
      sealFile(keyring, file.bytes, DOCUMENT_CONTEXT.content(item.id)),
    ]);
    // Plan unique 38 : un contrat de travail qui parle d'assurance collective est relevé, sur place.
    await noteEmploymentHint(client, keyring, item.id, file.bytes, type, data.category, actor);
    // Jamais le titre ni le nom du fichier à l'audit : la catégorie et la taille.
    await audit(client, {
      actor,
      action: "documents.vault_uploaded",
      target: item.id,
      details: { category: data.category, sizeBytes: file.bytes.length },
      ...meta,
    });
    return item.id;
  });
}

/** Fichier du coffre, déchiffré (connexion récente). L'ouverture est notée à l'audit. */
export async function readVaultFile(
  db: Queryable,
  keyring: Keyring,
  id: string,
  actor: Actor,
  meta: Meta = {},
): Promise<{ fileName: string; mimeType: FileType; bytes: Buffer }> {
  const document = await getDocument(db, id, keyring);
  if (!document || document.storage !== "vault") throw new AppError("NOT_FOUND");
  const row = (await db.query<{ content_enc: Buffer }>(`SELECT content_enc FROM document_files WHERE document_item_id = $1`, [id])).rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  const bytes = openFile(keyring, row.content_enc, DOCUMENT_CONTEXT.content(id));
  await audit(db, { actor, action: "documents.vault_downloaded", target: id, details: { category: document.category }, ...meta });
  return { fileName: document.fileName ?? "document", mimeType: document.mimeType!, bytes };
}

/**
 * Supprime un document du coffre : le fichier et ses noms chiffrés sont
 * EFFACÉS (pas seulement masqués) ; l'élément est archivé pour garder les
 * liens et l'historique, sous son titre (générique pour la santé).
 */
export async function deleteVaultDocument(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const found = await client.query<{ category: Category }>(
      `DELETE FROM documents WHERE item_id = $1 AND storage = 'vault' RETURNING category`,
      [id],
    );
    if (!found.rowCount) throw new AppError("NOT_FOUND");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "documents.vault_deleted", target: id, details: { category: found.rows[0]!.category }, ...meta });
  });
}

/** Date limite de la tâche « Renouveler » : la date d'expiration, ou aujourd'hui si elle est passée. */
export function renewalDueOn(expiresOn: string, today: string): string {
  return expiresOn < today ? today : expiresOn;
}

/** Jours avant l'expiration (pour l'importance de la tâche). */
export function isUrgentRenewal(expiresOn: string, today: string): boolean {
  return expiresOn <= addDays(today, 7);
}
