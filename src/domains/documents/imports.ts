import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import type { Logger } from "../../lib/logger";
import { isModuleEnabled } from "../../lib/modules/settings";
import { notify } from "../../lib/notifications/notifications";
import { getMailAttachment } from "../mail/attachments";
import { checkFile, storeInVault } from "./documents";
import {
  CAPTURE_CATEGORIES,
  CATEGORY_IDS,
  isImportableAttachment,
  safeFileName,
  titleFromFileName,
  VAULT_ONLY,
  type Category,
  type FileType,
  type Storage,
} from "./format";
import {
  activePaperlessConnector,
  applyPaperlessDocument,
  PaperlessAuthError,
  setDocumentCategory,
  type PaperlessLookups,
  type PaperlessRemote,
} from "./paperless";
import { DOCUMENT_CONTEXT, openFile, openText, sealFile, sealText } from "./secure";

/**
 * File des documents à ranger (ADR 0025) : pièces jointes de mails et photos
 * envoyées par un Raccourci iOS. Le worker les fait avancer, sans jamais
 * bloquer l'écran :
 *
 *   pending ─(connecteur du compte mail : téléchargement)─► ready
 *   ready ─(coffre : tout de suite)───────────────────────► done
 *   ready ─(connecteur Paperless : envoi)─► sent ─(tâche Paperless finie)─► done
 *
 * Le fichier en attente est chiffré (contexte propre à l'import) et effacé
 * dès que le document est rangé. Une étape en panne réessaie à 1, 2, 5, 10,
 * 30 minutes… ; après 10 essais : « échec », une notification sans titre, et
 * « Réessayer » dans Documents.
 */
export const MAX_IMPORT_ATTEMPTS = 10;
const BACKOFF_MINUTES = [1, 2, 5, 10, 30, 60, 120, 240, 480];
/** Paperless qui n'a pas fini au bout de ce délai : la tâche est considérée perdue. */
const PAPERLESS_TASK_TIMEOUT_MS = 24 * 3_600_000;

type Meta = { ipAddress?: string | null; userAgent?: string | null };
export type ImportStatus = "pending" | "ready" | "sent" | "done" | "failed";

export type DocumentImport = {
  id: string;
  source: "mail_attachment" | "capture";
  destination: Storage;
  category: Category;
  /** Titre (ou nom du fichier) ; null pour un document sensible tant que la connexion n'est pas récente. */
  title: string | null;
  fileType: string | null;
  sizeBytes: number | null;
  status: ImportStatus;
  attempts: number;
  lastError: string | null;
  documentId: string | null;
  mailItemId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type ImportRow = {
  id: string;
  source: DocumentImport["source"];
  mail_item_id: string | null;
  mail_connector_id: string | null;
  attachment_id: string | null;
  destination: Storage;
  category: Category;
  title_enc: string | null;
  file_name_enc: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  status: ImportStatus;
  paperless_connector_id: string | null;
  paperless_task_id: string | null;
  document_item_id: string | null;
  attempts: number;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
};

const COLUMNS = `id, source, mail_item_id, mail_connector_id, attachment_id, destination, category, title_enc, file_name_enc,
  mime_type, size_bytes, status, paperless_connector_id, paperless_task_id, document_item_id, attempts, last_error, created_at, updated_at`;

function destinationFor(category: Category, paperless: string | null): Storage {
  return VAULT_ONLY.includes(category) || !paperless ? "vault" : "paperless";
}

function nextAttempt(attempts: number, now: Date): Date {
  return new Date(now.getTime() + BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length - 1)]! * 60_000);
}

/** Message d'erreur sans contenu, assez court pour l'écran. */
function errorText(error: unknown): string {
  if (error instanceof AppError) return error.message;
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 300);
}

// ── Lecture ───────────────────────────────────────────────────────────────

/**
 * Imports en cours, en échec, ou finis ces 7 derniers jours. Le titre d'un
 * document sensible (identité, santé) ne s'affiche qu'avec `revealSensitive`
 * (connexion récente).
 */
export async function listImports(db: Queryable, keyring: Keyring, options: { revealSensitive: boolean }): Promise<DocumentImport[]> {
  const rows = await db.query<ImportRow>(
    `SELECT ${COLUMNS} FROM document_imports
      WHERE status <> 'done' OR updated_at > now() - interval '7 days'
      ORDER BY (status = 'failed') DESC, (status = 'done'), created_at DESC
      LIMIT 100`,
  );
  return rows.rows.map((r) => {
    const visible = options.revealSensitive || !VAULT_ONLY.includes(r.category);
    const title = visible
      ? (openText(keyring, r.title_enc, DOCUMENT_CONTEXT.importTitle(r.id)) ??
        openText(keyring, r.file_name_enc, DOCUMENT_CONTEXT.importFileName(r.id)))
      : null;
    return {
      id: r.id,
      source: r.source,
      destination: r.destination,
      category: r.category,
      title,
      fileType: r.mime_type,
      sizeBytes: r.size_bytes,
      status: r.status,
      attempts: r.attempts,
      lastError: r.last_error,
      documentId: r.document_item_id,
      mailItemId: r.mail_item_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });
}

/** État des pièces jointes d'un mail déjà demandées (fiche du mail). */
export async function importsForMail(
  db: Queryable,
  mailItemId: string,
): Promise<Map<string, { status: ImportStatus; documentId: string | null }>> {
  const rows = await db.query<{ attachment_id: string; status: ImportStatus; document_item_id: string | null }>(
    `SELECT DISTINCT ON (attachment_id) attachment_id, status, document_item_id FROM document_imports
      WHERE mail_item_id = $1 ORDER BY attachment_id, created_at DESC`,
    [mailItemId],
  );
  return new Map(rows.rows.map((r) => [r.attachment_id, { status: r.status, documentId: r.document_item_id }]));
}

// ── Demandes ──────────────────────────────────────────────────────────────

export const mailImportSchema = z.object({
  mailItemId: z.uuid(),
  attachmentId: z.string().min(1).max(2000),
  category: z.enum(CATEGORY_IDS),
  title: z.string().trim().min(1).max(200).nullish(),
});

/**
 * « Ranger cette pièce jointe » : la demande est notée tout de suite ; le
 * connecteur du compte mail télécharge le fichier dans la minute.
 */
export async function requestMailImport(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof mailImportSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<{ id: string; destination: Storage }> {
  const data = mailImportSchema.parse(input);
  const ref = await getMailAttachment(db, data.mailItemId, data.attachmentId);
  if (!ref) throw new AppError("NOT_FOUND", "pièce jointe introuvable");
  if (!isImportableAttachment(ref.attachment)) {
    throw new AppError("INVALID_INPUT", "seuls les PDF et les images (20 Mo au plus) se rangent dans Documents");
  }
  const destination = destinationFor(data.category, await activePaperlessConnector(db));
  const id = randomUUID();
  try {
    await withTransaction(db, async (client) => {
      await client.query(
        `INSERT INTO document_imports (id, source, mail_item_id, mail_connector_id, attachment_id, destination, category,
                                       title_enc, file_name_enc, mime_type, size_bytes)
         VALUES ($1, 'mail_attachment', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          id,
          ref.mailItemId,
          ref.connectorId,
          ref.attachment.id,
          destination,
          data.category,
          sealText(keyring, data.title ?? titleFromFileName(ref.attachment.filename), DOCUMENT_CONTEXT.importTitle(id)),
          sealText(keyring, ref.attachment.filename.slice(0, 300), DOCUMENT_CONTEXT.importFileName(id)),
          ref.attachment.mimeType.slice(0, 100),
          ref.attachment.size > 0 ? ref.attachment.size : null,
        ],
      );
      await emitEvent(client, {
        type: "document.import_queued",
        actor,
        itemId: ref.mailItemId,
        payload: { source: "mail_attachment", destination },
      });
      await audit(client, {
        actor,
        action: "documents.import_requested",
        target: id,
        details: { source: "mail_attachment", destination, category: data.category },
        ...meta,
      });
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new AppError("CONFLICT", "cette pièce jointe est déjà rangée, ou en cours de rangement");
    }
    throw error;
  }
  return { id, destination };
}

export const captureCategorySchema = z.enum(CAPTURE_CATEGORIES).default("facture");

/**
 * Photo ou PDF envoyé par un Raccourci (« Range ce ticket ») : Paperless s'il
 * est branché, sinon le coffre. Jamais une catégorie sensible : un Raccourci
 * ne range pas de papiers d'identité ni de documents de santé.
 */
export async function queueCapture(
  db: Queryable,
  keyring: Keyring,
  input: { fileName: string; bytes: Buffer; title?: string | null; category?: string | null },
  actor: Actor,
  meta: Meta = {},
): Promise<{ id: string; destination: Storage; documentId: string | null }> {
  const category = captureCategorySchema.parse(input.category ?? undefined);
  const type = checkFile(input.bytes);
  const fileName = safeFileName(input.fileName || "capture", type);
  const title = input.title?.trim().slice(0, 200) || titleFromFileName(fileName);
  const destination = destinationFor(category, await activePaperlessConnector(db));
  const id = randomUUID();
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO document_imports (id, source, destination, category, title_enc, file_name_enc, mime_type, size_bytes, content_enc, status)
       VALUES ($1, 'capture', $2, $3, $4, $5, $6, $7, $8, 'ready')`,
      [
        id,
        destination,
        category,
        sealText(keyring, title, DOCUMENT_CONTEXT.importTitle(id)),
        sealText(keyring, fileName, DOCUMENT_CONTEXT.importFileName(id)),
        type,
        input.bytes.length,
        sealFile(keyring, input.bytes, DOCUMENT_CONTEXT.importContent(id)),
      ],
    );
    await emitEvent(client, { type: "document.import_queued", actor, itemId: null, payload: { source: "capture", destination } });
    await audit(client, {
      actor,
      action: "documents.import_requested",
      target: id,
      details: { source: "capture", destination, category },
      ...meta,
    });
  });
  const documentId = destination === "vault" ? await fileVaultImport(db, keyring, id, actor) : null;
  return { id, destination, documentId };
}

/** « Réessayer » un import en échec : repart de l'étape qui manque (téléchargement ou envoi). */
export async function retryImport(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE document_imports
          SET status = CASE WHEN content_enc IS NULL THEN 'pending' ELSE 'ready' END,
              attempts = 0, next_attempt_at = now(), last_error = NULL, paperless_task_id = NULL
        WHERE id = $1 AND status = 'failed' AND (content_enc IS NOT NULL OR source = 'mail_attachment')`,
      [id],
    );
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "rien à réessayer : l'import n'est pas en échec, ou son fichier n'existe plus");
    await audit(client, { actor, action: "documents.import_retried", target: id, ...meta });
  });
}

// ── Étapes du worker ──────────────────────────────────────────────────────

async function failImport(db: Queryable, row: Pick<ImportRow, "id" | "attempts">, message: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE document_imports SET status = 'failed', last_error = $2 WHERE id = $1`, [row.id, message.slice(0, 500)]);
    await emitEvent(client, { type: "document.import_failed", actor, itemId: null, payload: { attempts: row.attempts } });
    // Sans titre : la notification peut s'afficher sur un écran verrouillé.
    await notify(client, {
      level: "warning",
      title: "Un document n'a pas pu être rangé",
      body: message.slice(0, 300),
      href: "/documents#a-ranger",
      source: actor,
      dedupeKey: `document-import:${row.id}:${row.attempts}`,
    });
  });
}

/** Erreur passagère (réseau, service occupé) : nouvel essai plus tard, puis échec après 10 essais. */
async function postpone(db: Queryable, row: Pick<ImportRow, "id" | "attempts">, error: unknown, actor: Actor, now: Date): Promise<void> {
  const attempts = row.attempts + 1;
  if (attempts >= MAX_IMPORT_ATTEMPTS) {
    await failImport(db, { id: row.id, attempts }, errorText(error), actor);
    return;
  }
  await db.query(`UPDATE document_imports SET attempts = $2, next_attempt_at = $3, last_error = $4 WHERE id = $1`, [
    row.id,
    attempts,
    nextAttempt(attempts - 1, now),
    errorText(error).slice(0, 500),
  ]);
}

/** Range dans le coffre un import prêt (fichier déjà téléchargé et chiffré). Retourne le document créé. */
export async function fileVaultImport(db: Queryable, keyring: Keyring, id: string, actor: Actor): Promise<string> {
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<ImportRow & { content_enc: Buffer }>(
        `SELECT ${COLUMNS}, content_enc FROM document_imports WHERE id = $1 AND status = 'ready' AND destination = 'vault' FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    const fileName = openText(keyring, row.file_name_enc, DOCUMENT_CONTEXT.importFileName(id)) ?? "document";
    const title = openText(keyring, row.title_enc, DOCUMENT_CONTEXT.importTitle(id)) ?? titleFromFileName(fileName);
    const bytes = openFile(keyring, row.content_enc, DOCUMENT_CONTEXT.importContent(id));
    const documentId = await storeInVault(client, keyring, { title, category: row.category }, { name: fileName, bytes }, actor);
    if (row.mail_item_id) await linkItems(client, { fromItemId: documentId, toItemId: row.mail_item_id, relation: "created_from" }, actor);
    await client.query(
      `UPDATE document_imports SET status = 'done', document_item_id = $2, content_enc = NULL, last_error = NULL WHERE id = $1`,
      [id, documentId],
    );
    await emitEvent(client, { type: "document.import_completed", actor, itemId: documentId, payload: { destination: "vault" } });
    return documentId;
  });
}

/** Télécharge le contenu d'une pièce jointe chez le fournisseur (Gmail, Outlook). null : elle n'existe plus. */
export type AttachmentDownloader = (providerId: string, attachmentId: string) => Promise<Buffer | null>;

/**
 * Étape du connecteur d'un compte mail (dans son `push`) : télécharge les
 * pièces jointes demandées, vérifie leur type réel, les chiffre ; celles qui
 * vont au coffre y sont rangées aussitôt. N'ouvre pas la connexion au
 * fournisseur s'il n'y a rien à faire.
 */
export async function downloadMailAttachments(
  pool: Pool,
  keyring: Keyring,
  connectorId: string,
  getDownloader: () => Promise<AttachmentDownloader>,
  options: { actor: Actor; logger?: Logger; now?: Date },
): Promise<number> {
  if (!(await isModuleEnabled(pool, "documents"))) return 0;
  const now = options.now ?? new Date();
  const due = (
    await pool.query<ImportRow>(
      `SELECT ${COLUMNS} FROM document_imports
        WHERE source = 'mail_attachment' AND status = 'pending' AND mail_connector_id = $1 AND next_attempt_at <= $2
        ORDER BY created_at LIMIT 5`,
      [connectorId, now],
    )
  ).rows;
  if (!due.length) return 0;
  const download = await getDownloader();
  let done = 0;
  for (const row of due) {
    const ref = await getMailAttachment(pool, row.mail_item_id!, row.attachment_id!);
    if (!ref) {
      await failImport(pool, row, "le mail n'existe plus dans SYLAS", options.actor);
      continue;
    }
    let bytes: Buffer | null;
    try {
      bytes = await download(ref.providerId, ref.attachment.id);
    } catch (error) {
      options.logger?.warn("pièce jointe : téléchargement en échec", { import: row.id, error: errorText(error) });
      await postpone(pool, row, error, options.actor, now);
      continue;
    }
    if (!bytes) {
      await failImport(pool, row, "la pièce jointe n'existe plus chez le fournisseur", options.actor);
      continue;
    }
    let type: FileType;
    try {
      type = checkFile(bytes);
    } catch (error) {
      await failImport(pool, row, errorText(error), options.actor);
      continue;
    }
    await pool.query(
      `UPDATE document_imports SET status = 'ready', content_enc = $2, mime_type = $3, size_bytes = $4, file_name_enc = $5,
              attempts = 0, last_error = NULL, next_attempt_at = now()
        WHERE id = $1 AND status = 'pending'`,
      [
        row.id,
        sealFile(keyring, bytes, DOCUMENT_CONTEXT.importContent(row.id)),
        type,
        bytes.length,
        sealText(keyring, safeFileName(ref.attachment.filename, type), DOCUMENT_CONTEXT.importFileName(row.id)),
      ],
    );
    if (row.destination === "vault") await fileVaultImport(pool, keyring, row.id, options.actor);
    done++;
  }
  return done;
}

/**
 * Étape du connecteur Paperless (dans son `push`) : envoie les fichiers prêts,
 * puis suit leur traitement par Paperless (OCR, classement) jusqu'au document
 * créé. Un doublon (déjà dans Paperless) compte comme rangé : il est relié au
 * document existant.
 */
export async function pushPaperlessImports(
  pool: Pool,
  keyring: Keyring,
  connector: { id: string; contextId: string | null },
  getRemote: () => Promise<PaperlessRemote>,
  options: { actor: Actor; logger?: Logger; now?: Date },
): Promise<{ sent: number; done: number; failed: number }> {
  const counts = { sent: 0, done: 0, failed: 0 };
  if (!(await isModuleEnabled(pool, "documents"))) return counts;
  const now = options.now ?? new Date();
  const due = (
    await pool.query<ImportRow & { content_enc: Buffer | null }>(
      `SELECT ${COLUMNS}, content_enc FROM document_imports
        WHERE destination = 'paperless' AND status IN ('ready', 'sent') AND next_attempt_at <= $2
          AND (paperless_connector_id = $1 OR (paperless_connector_id IS NULL AND status = 'ready'))
        ORDER BY created_at LIMIT 10`,
      [connector.id, now],
    )
  ).rows;
  if (!due.length) return counts;
  const remote = await getRemote();
  let lookups: PaperlessLookups | null = null;

  const finish = async (row: ImportRow, paperlessId: number): Promise<boolean> => {
    const doc = await remote.getDocument(paperlessId);
    if (!doc) return false;
    lookups ??= await remote.lookups();
    await withTransaction(pool, async (client) => {
      const { id } = await applyPaperlessDocument(
        client,
        { connectorId: connector.id, contextId: connector.contextId, actor: options.actor },
        doc,
        lookups!,
      );
      // La catégorie choisie par Alex l'emporte sur celle déduite du type Paperless.
      await setDocumentCategory(client, id, row.category);
      if (row.mail_item_id)
        await linkItems(client, { fromItemId: id, toItemId: row.mail_item_id, relation: "created_from" }, options.actor);
      await client.query(
        `UPDATE document_imports SET status = 'done', document_item_id = $2, content_enc = NULL, last_error = NULL WHERE id = $1`,
        [row.id, id],
      );
      await emitEvent(client, {
        type: "document.import_completed",
        actor: options.actor,
        itemId: id,
        payload: { destination: "paperless" },
      });
    });
    return true;
  };

  for (const row of due) {
    try {
      if (row.status === "ready") {
        const fileName = openText(keyring, row.file_name_enc, DOCUMENT_CONTEXT.importFileName(row.id)) ?? "document.pdf";
        const title = openText(keyring, row.title_enc, DOCUMENT_CONTEXT.importTitle(row.id)) ?? titleFromFileName(fileName);
        const bytes = openFile(keyring, row.content_enc!, DOCUMENT_CONTEXT.importContent(row.id));
        const taskId = await remote.upload({ fileName, mimeType: row.mime_type ?? "application/pdf", bytes }, { title, created: null });
        await pool.query(
          `UPDATE document_imports SET status = 'sent', paperless_task_id = $2, paperless_connector_id = $3, attempts = 0,
                  last_error = NULL, next_attempt_at = $4
            WHERE id = $1`,
          [row.id, taskId.slice(0, 100), connector.id, new Date(now.getTime() + 20_000)],
        );
        counts.sent++;
        continue;
      }
      const state = await remote.task(row.paperless_task_id!);
      if (!state || state.status === "pending" || state.status === "started") {
        if (now.getTime() - row.updated_at.getTime() > PAPERLESS_TASK_TIMEOUT_MS && row.attempts >= 1) {
          await failImport(pool, row, "Paperless n'a pas fini de traiter le document en 24 heures", options.actor);
          counts.failed++;
        } else {
          await pool.query(`UPDATE document_imports SET next_attempt_at = $2, attempts = attempts + $3 WHERE id = $1`, [
            row.id,
            new Date(now.getTime() + 30_000),
            state ? 0 : 1,
          ]);
        }
        continue;
      }
      const paperlessId = state.status === "success" ? state.documentId : state.duplicateOf;
      if (paperlessId) {
        if (await finish(row, paperlessId)) counts.done++;
        else await postpone(pool, row, new Error("document introuvable dans Paperless"), options.actor, now);
        continue;
      }
      await failImport(pool, row, `Paperless a refusé le document${state.reason ? ` : ${state.reason.slice(0, 200)}` : ""}`, options.actor);
      counts.failed++;
    } catch (error) {
      if (error instanceof PaperlessAuthError) throw error;
      options.logger?.warn("Paperless : envoi en échec", { import: row.id, error: errorText(error) });
      await postpone(pool, row, error, options.actor, now);
    }
  }
  return counts;
}

/** Ménage quotidien : les imports finis depuis 90 jours et les échecs abandonnés depuis 30 jours disparaissent. */
export async function purgeOldImports(db: Queryable): Promise<number> {
  const deleted = await db.query(
    `DELETE FROM document_imports
      WHERE (status = 'done' AND updated_at < now() - interval '90 days')
         OR (status = 'failed' AND updated_at < now() - interval '30 days')`,
  );
  return deleted.rowCount ?? 0;
}
