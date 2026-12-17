import type { Pool } from "../../lib/db";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { callClaudeJson, type AiDeps } from "../../ai/gateway";
import {
  DOCUMENT_PROMPT_VERSION,
  documentJsonSchema,
  documentResultSchema,
  documentSystemPrompt,
  documentUserContent,
  type DocumentReading,
} from "../../ai/prompts/document-reading";
import { createProposal } from "../assistant/proposals";
import { CATEGORY_IDS, type Category } from "./format";
import { getDocument, readVaultFile, updateDocument } from "./documents";
import { pdfText } from "./pdf-text";
import { openText, sealText } from "./secure";

/**
 * Lecture d'un document par Claude (17 décembre 2026, zone « Déposer ») :
 * le texte du PDF, masqué, part chez Claude SANS AUCUN OUTIL ; SYLAS garde
 * un résumé et des faits (chiffrés), propose les tâches, et montre les dates
 * lues pour qu'Alex les applique. L'assistant s'en sert ensuite pour
 * répondre (« quel est mon préavis ? ») et rend le fichier sur demande.
 *
 * Jamais lus : les papiers d'identité et les documents de santé (ils restent
 * au coffre, sans quitter la machine), ni un scan sans texte.
 */
export const NEVER_READ: readonly Category[] = ["identite", "sante"];
/** En dessous, c'est un scan ou une page de garde : rien d'utile à lire. */
const MIN_TEXT_CHARS = 40;

export const INSIGHT_CONTEXT = {
  summary: (id: string) => `document:${id}:summary`,
  facts: (id: string) => `document:${id}:facts`,
} as const;

export type DocumentInsight = {
  documentId: string;
  summary: string;
  facts: { label: string; value: string }[];
  suggestedDocumentDate: string | null;
  suggestedExpiresOn: string | null;
  pages: number;
  readAt: Date;
};

export type ReadOutcome =
  | { status: "done"; reading: DocumentReading; proposals: number }
  | { status: "unreadable"; reason: string }
  | { status: "skipped"; reason: string };

export async function readDocumentWithClaude(
  pool: Pool,
  deps: AiDeps,
  documentId: string,
  actor: Actor,
  today = localDate(),
  /** Dépôt sans titre choisi : le document prend le titre lu par Claude. */
  options: { adoptTitle?: boolean } = {},
): Promise<ReadOutcome> {
  const document = await getDocument(pool, documentId, deps.keyring);
  if (!document || document.storage !== "vault") throw new AppError("NOT_FOUND", "document introuvable dans le coffre");
  if (NEVER_READ.includes(document.category)) {
    return { status: "skipped", reason: "les papiers d'identité et la santé ne partent jamais chez Claude" };
  }
  const file = await readVaultFile(pool, deps.keyring, documentId, actor);
  if (file.mimeType !== "application/pdf") {
    await markRead(pool, documentId, "unreadable");
    return { status: "unreadable", reason: "seuls les PDF sont lus pour l'instant (une photo n'est pas masquable avant envoi)" };
  }
  let extracted: { pages: number; text: string };
  try {
    extracted = await pdfText(file.bytes);
  } catch {
    await markRead(pool, documentId, "failed");
    return { status: "unreadable", reason: "PDF illisible" };
  }
  if (extracted.text.replace(/\s/g, "").length < MIN_TEXT_CHARS) {
    await markRead(pool, documentId, "unreadable");
    return { status: "unreadable", reason: "pas de texte dans ce PDF (un scan ?)" };
  }

  const categories = CATEGORY_IDS.filter((c) => !NEVER_READ.includes(c));
  const schema = documentResultSchema(categories);
  const { value } = await callClaudeJson(
    pool,
    deps,
    {
      purpose: "documents",
      system: documentSystemPrompt(categories),
      messages: [{ role: "user", content: documentUserContent({ today, fileName: file.fileName, text: extracted.text }) }],
      jsonSchema: documentJsonSchema(categories),
      maxTokens: 1800,
      actor,
      itemId: documentId,
    },
    (raw) => schema.parse(raw),
  );

  await withTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO document_insights (document_item_id, summary_enc, facts_enc, suggested_document_date, suggested_expires_on, pages, prompt_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (document_item_id) DO UPDATE SET summary_enc = EXCLUDED.summary_enc, facts_enc = EXCLUDED.facts_enc,
         suggested_document_date = EXCLUDED.suggested_document_date, suggested_expires_on = EXCLUDED.suggested_expires_on,
         pages = EXCLUDED.pages, prompt_version = EXCLUDED.prompt_version, read_at = now()`,
      [
        documentId,
        sealText(deps.keyring, value.summary, INSIGHT_CONTEXT.summary(documentId)),
        sealText(deps.keyring, JSON.stringify(value.facts), INSIGHT_CONTEXT.facts(documentId)),
        value.documentDate,
        value.expiresOn,
        Math.max(1, Math.min(extracted.pages, 500)),
        DOCUMENT_PROMPT_VERSION,
      ],
    );
    await client.query(`UPDATE documents SET read_status = 'done' WHERE item_id = $1`, [documentId]);
    if (options.adoptTitle) await updateDocument(client, deps.keyring, documentId, { title: value.title }, actor);
    // Des nombres seulement : ni le titre, ni un fait, ni une date.
    await emitEvent(client, {
      type: "document.read",
      actor,
      itemId: documentId,
      payload: { facts: value.facts.length, tasks: value.tasks.length },
    });
    await audit(client, {
      actor,
      action: "documents.read_by_ai",
      target: documentId,
      details: { category: document.category, pages: extracted.pages },
    });
  });

  for (const task of value.tasks) {
    await createProposal(
      pool,
      {
        kind: "create_task",
        payload: { title: task.title, dueOn: task.dueOn, contextId: document.contextId, notes: `D'après le document « ${value.title} ».` },
        source: "automation",
      },
      actor,
    );
  }
  return { status: "done", reading: value, proposals: value.tasks.length };
}

async function markRead(db: Queryable, documentId: string, status: "unreadable" | "failed"): Promise<void> {
  await db.query(`UPDATE documents SET read_status = $2 WHERE item_id = $1`, [documentId, status]);
}

type InsightRow = {
  document_item_id: string;
  summary_enc: string;
  facts_enc: string;
  suggested_document_date: string | null;
  suggested_expires_on: string | null;
  pages: number;
  read_at: Date;
};

const INSIGHT_SELECT = `SELECT document_item_id, summary_enc, facts_enc, suggested_document_date::text, suggested_expires_on::text, pages, read_at
  FROM document_insights`;

function toInsight(keyring: Keyring, r: InsightRow): DocumentInsight {
  return {
    documentId: r.document_item_id,
    summary: openText(keyring, r.summary_enc, INSIGHT_CONTEXT.summary(r.document_item_id)) ?? "",
    facts: JSON.parse(openText(keyring, r.facts_enc, INSIGHT_CONTEXT.facts(r.document_item_id)) ?? "[]") as DocumentInsight["facts"],
    suggestedDocumentDate: r.suggested_document_date,
    suggestedExpiresOn: r.suggested_expires_on,
    pages: r.pages,
    readAt: r.read_at,
  };
}

export async function getDocumentInsight(db: Queryable, keyring: Keyring, documentId: string): Promise<DocumentInsight | null> {
  const row = (await db.query<InsightRow>(`${INSIGHT_SELECT} WHERE document_item_id = $1`, [documentId])).rows[0];
  return row ? toInsight(keyring, row) : null;
}

export type DocumentMatch = DocumentInsight & { title: string; category: Category };

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Les documents lus qui parlent de `query` (titre, résumé, faits), les plus
 * pertinents d'abord. Résumés et faits sont chiffrés : la recherche se fait
 * après déchiffrement, en mémoire (quelques centaines de documents au plus).
 */
export async function searchDocumentInsights(db: Queryable, keyring: Keyring, query: string, limit = 5): Promise<DocumentMatch[]> {
  const rows = (
    await db.query<InsightRow & { category: Category }>(
      `SELECT x.document_item_id, x.summary_enc, x.facts_enc, x.suggested_document_date::text, x.suggested_expires_on::text, x.pages, x.read_at,
              d.category
         FROM document_insights x JOIN documents d ON d.item_id = x.document_item_id JOIN items i ON i.id = d.item_id
        WHERE i.archived_at IS NULL
        ORDER BY x.read_at DESC LIMIT 500`,
    )
  ).rows;
  const words = fold(query)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
  const scored: { match: DocumentMatch; score: number }[] = [];
  for (const r of rows) {
    const document = await getDocument(db, r.document_item_id, keyring);
    if (!document) continue;
    const insight = toInsight(keyring, r);
    const title = document.title;
    const haystack = fold([title, insight.summary, ...insight.facts.flatMap((f) => [f.label, f.value])].join(" "));
    const score = words.length ? words.filter((w) => haystack.includes(w)).length : 1;
    if (score > 0) scored.push({ match: { ...insight, title, category: r.category }, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || b.match.readAt.getTime() - a.match.readAt.getTime())
    .slice(0, limit)
    .map((s) => s.match);
}

/** Où en est la lecture d'un document : lu, illisible (scan), en échec, ou jamais tenté (null). */
export async function documentReadStatus(db: Queryable, documentId: string): Promise<"done" | "unreadable" | "failed" | null> {
  return (
    (
      await db.query<{ read_status: "done" | "unreadable" | "failed" | null }>(`SELECT read_status FROM documents WHERE item_id = $1`, [
        documentId,
      ])
    ).rows[0]?.read_status ?? null
  );
}
