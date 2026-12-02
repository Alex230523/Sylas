import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem } from "../../lib/items/items";
import { zonedTimeToInstant } from "../../lib/time";
import { categoryFromPaperlessType, type Category } from "./format";

/**
 * Ce que SYLAS attend de Paperless-ngx (ADR 0025), quel que soit le moyen de
 * l'atteindre : le connecteur (src/connectors/paperless) le fait par l'API
 * REST, les tests par un faux serveur.
 *
 * Paperless est la source des métadonnées de ses documents (titre,
 * correspondant, type, étiquettes, date) : SYLAS les lit et ne les modifie
 * jamais. SYLAS y ENVOIE seulement des fichiers qu'Alex a choisi d'y ranger.
 */
export type PaperlessDocument = {
  id: number;
  title: string;
  correspondent: number | null;
  documentType: number | null;
  tags: number[];
  /** Date du document (AAAA-MM-JJ). */
  created: string | null;
  /** Dernière modification (ISO), pour la lecture des seuls changements. */
  modified: string;
  originalFileName: string | null;
};

export type PaperlessLookups = {
  correspondents: Map<number, string>;
  documentTypes: Map<number, string>;
  tags: Map<number, string>;
};

export type PaperlessTaskState = {
  status: "pending" | "started" | "success" | "failure" | "revoked";
  documentId: number | null;
  /** Doublon d'un document déjà dans Paperless. */
  duplicateOf: number | null;
  reason: string | null;
};

export type PaperlessDownload = { body: ReadableStream<Uint8Array>; contentType: string; size: number | null };

export type PaperlessRemote = {
  lookups(): Promise<PaperlessLookups>;
  /** Une page de documents modifiés après `since` (ISO), du plus ancien au plus récent. */
  documentsModifiedSince(since: string | null, page: number): Promise<{ documents: PaperlessDocument[]; hasMore: boolean }>;
  /** Identifiants de tous les documents (repère les suppressions). */
  documentIds(): Promise<number[]>;
  getDocument(id: number): Promise<PaperlessDocument | null>;
  upload(file: { fileName: string; mimeType: string; bytes: Buffer }, meta: { title: string; created: string | null }): Promise<string>;
  task(taskId: string): Promise<PaperlessTaskState | null>;
  download(id: number): Promise<PaperlessDownload | null>;
};

export class PaperlessAuthError extends Error {
  constructor(message = "Paperless refuse le jeton : recrée-le dans Paperless (Mon profil) et recolle-le dans Réglages › Documents") {
    super(message);
    this.name = "PaperlessAuthError";
  }
}

export const PAPERLESS_SOURCE = "paperless";
const externalId = (connectorId: string, id: number) => `${connectorId}:${id}`;

/** Titre lisible d'un document Paperless (le titre, sinon le nom du fichier). */
function displayTitle(doc: PaperlessDocument): string {
  return (doc.title || doc.originalFileName || `Document ${doc.id}`).replace(/\s+/g, " ").trim().slice(0, 500);
}

function summaryOf(correspondent: string | null, type: string | null): string | null {
  return [correspondent, type].filter(Boolean).join(" · ") || null;
}

/**
 * Range (ou met à jour) un document Paperless dans SYLAS. Ce qui est propre à
 * SYLAS n'est jamais écrasé : catégorie (choisie à la création, d'après le
 * type, puis modifiable), expiration, rappel, contexte, liens.
 */
export async function applyPaperlessDocument(
  db: Queryable,
  input: { connectorId: string; contextId: string | null; actor: Actor },
  doc: PaperlessDocument,
  lookups: PaperlessLookups,
): Promise<{ id: string; outcome: "created" | "updated" | "unchanged" }> {
  const correspondent = doc.correspondent ? (lookups.correspondents.get(doc.correspondent) ?? null) : null;
  const documentType = doc.documentType ? (lookups.documentTypes.get(doc.documentType) ?? null) : null;
  const tags = doc.tags.map((t) => lookups.tags.get(t)).filter((t): t is string => Boolean(t));
  const title = displayTitle(doc);
  const summary = summaryOf(correspondent, documentType);
  const occurredAt = doc.created ? zonedTimeToInstant(doc.created, "12:00") : null;
  return withTransaction(db, async (client) => {
    const existing = (
      await client.query<{
        item_id: string;
        title: string;
        summary: string | null;
        occurred_at: Date | null;
        correspondent: string | null;
        document_type: string | null;
        tags: string[];
        document_date: string | null;
      }>(
        `SELECT d.item_id, i.title, i.summary, i.occurred_at, d.correspondent, d.document_type, d.tags, d.document_date
           FROM documents d JOIN items i ON i.id = d.item_id
          WHERE d.connector_id = $1 AND d.paperless_id = $2 FOR UPDATE OF d`,
        [input.connectorId, doc.id],
      )
    ).rows[0];
    if (!existing) {
      const item = await createItem(
        client,
        {
          kind: "document",
          title,
          summary,
          contextId: input.contextId,
          source: PAPERLESS_SOURCE,
          externalId: externalId(input.connectorId, doc.id),
          occurredAt,
        },
        input.actor,
      );
      await client.query(
        `INSERT INTO documents (item_id, storage, category, connector_id, paperless_id, correspondent, document_type, tags,
                                document_date, remote_modified_at)
         VALUES ($1, 'paperless', $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          item.id,
          categoryFromPaperlessType(documentType),
          input.connectorId,
          doc.id,
          correspondent,
          documentType,
          tags,
          doc.created,
          doc.modified,
        ],
      );
      return { id: item.id, outcome: "created" as const };
    }
    const changed: string[] = [];
    if (existing.title !== title) changed.push("title");
    if (existing.summary !== summary) changed.push("summary");
    if ((existing.occurred_at?.getTime() ?? null) !== (occurredAt?.getTime() ?? null)) changed.push("occurredAt");
    if (existing.correspondent !== correspondent) changed.push("correspondent");
    if (existing.document_type !== documentType) changed.push("documentType");
    if (JSON.stringify(existing.tags) !== JSON.stringify(tags)) changed.push("tags");
    if (existing.document_date !== doc.created) changed.push("documentDate");
    await client.query(
      `UPDATE documents SET correspondent = $2, document_type = $3, tags = $4, document_date = $5, remote_modified_at = $6 WHERE item_id = $1`,
      [existing.item_id, correspondent, documentType, tags, doc.created, doc.modified],
    );
    if (!changed.length) return { id: existing.item_id, outcome: "unchanged" as const };
    // Le contexte n'est jamais touché : Alex a pu le changer dans SYLAS.
    await client.query(`UPDATE items SET title = $2, summary = $3, occurred_at = $4 WHERE id = $1`, [
      existing.item_id,
      title,
      summary,
      occurredAt,
    ]);
    await emitEvent(client, { type: "item.updated", actor: input.actor, itemId: existing.item_id, payload: { fields: changed } });
    return { id: existing.item_id, outcome: "updated" as const };
  });
}

/** Paperless connaît-il ce document ? (identifiants déjà rangés dans SYLAS pour ce connecteur) */
export async function knownPaperlessIds(db: Queryable, connectorId: string): Promise<Map<number, string>> {
  const rows = await db.query<{ paperless_id: number; item_id: string }>(
    `SELECT paperless_id, item_id FROM documents WHERE connector_id = $1`,
    [connectorId],
  );
  return new Map(rows.rows.map((r) => [r.paperless_id, r.item_id]));
}

/**
 * Documents supprimés dans Paperless : l'élément est archivé (ses liens et son
 * historique restent), la fiche disparaît. Par prudence, une liste VIDE n'est
 * jamais crue (jeton d'un compte qui ne voit rien, panne) : rien n'est retiré.
 */
export async function removeMissingPaperlessDocuments(
  db: Queryable,
  connectorId: string,
  present: ReadonlySet<number>,
  actor: Actor,
): Promise<number> {
  if (!present.size) return 0;
  return withTransaction(db, async (client) => {
    const gone = await client.query<{ item_id: string }>(
      `DELETE FROM documents WHERE connector_id = $1 AND NOT (paperless_id = ANY($2::int[])) RETURNING item_id`,
      [connectorId, [...present]],
    );
    for (const row of gone.rows) await archiveItem(client, row.item_id, actor);
    return gone.rowCount ?? 0;
  });
}

/** Catégorie d'un document importé : celle qu'Alex a choisie l'emporte sur celle déduite du type Paperless. */
export async function setDocumentCategory(db: Queryable, id: string, category: Category): Promise<void> {
  await db.query(`UPDATE documents SET category = $2 WHERE item_id = $1 AND (storage = 'vault' OR $2 NOT IN ('identite', 'sante'))`, [
    id,
    category,
  ]);
}

/** Le connecteur Paperless branché et actif, s'il y en a un (destination des documents non sensibles). */
export async function activePaperlessConnector(db: Queryable): Promise<string | null> {
  const row = (await db.query<{ id: string }>(`SELECT id FROM connectors WHERE kind = 'paperless' AND enabled ORDER BY id LIMIT 1`))
    .rows[0];
  return row?.id ?? null;
}
