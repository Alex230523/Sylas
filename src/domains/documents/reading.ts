import type { Pool } from "../../lib/db";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { callClaudeJson, type AiDeps } from "../../ai/gateway";
import { getAiSettings } from "../../ai/settings";
import {
  DOCUMENT_PROMPT_VERSION,
  documentJsonSchema,
  documentResultSchema,
  documentSystemPrompt,
  documentUserContent,
  type DocumentPersonRead,
  type DocumentReading,
} from "../../ai/prompts/document-reading";
import { listContexts } from "../../lib/contexts/contexts";
import { createProposal } from "../assistant/proposals";
import { CATEGORY_IDS, type Category } from "./format";
import { folderNames, getDocument, readVaultFile, updateDocument } from "./documents";
import { matchFolder } from "./folders";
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
export const NEVER_READ: readonly Category[] = ["sante"];

/**
 * Les papiers d'identité : lus seulement si Alex l'a coché dans Réglages › Documents (30/12/2026, son choix ; éteint
 * par défaut). Même alors, seul le texte d'un PDF part, masqué (numéro national, numéro de carte, passeport) ; une
 * photo ou un scan ne part jamais. Le ticket d'un objet n'est jamais un papier d'identité (`inventory/receipt.ts`).
 */
export const READ_ON_REQUEST: readonly Category[] = ["identite"];

/** Ce document peut-il partir chez Claude ? La santé : jamais. L'identité : si Alex l'a choisi. */
export async function mayBeRead(db: Queryable, category: Category): Promise<boolean> {
  if (NEVER_READ.includes(category)) return false;
  if (!READ_ON_REQUEST.includes(category)) return true;
  return (await getAiSettings(db)).readIdentityDocuments;
}
/** En dessous, c'est un scan ou une page de garde : rien d'utile à lire. */
const MIN_TEXT_CHARS = 40;

export const INSIGHT_CONTEXT = {
  summary: (id: string) => `document:${id}:summary`,
  facts: (id: string) => `document:${id}:facts`,
  people: (id: string) => `document:${id}:people`,
} as const;

/** Une personne citée par le document ; `personId` une fois qu'Alex l'a reliée à une fiche. */
export type DocumentPerson = DocumentPersonRead & { personId?: string };

export type DocumentInsight = {
  documentId: string;
  summary: string;
  facts: { label: string; value: string }[];
  suggestedDocumentDate: string | null;
  suggestedExpiresOn: string | null;
  /** Rangement proposé par Claude (29/12/2026) : rien n'est appliqué sans Alex. */
  suggestedCategory: Category | null;
  suggestedContextId: string | null;
  suggestedFolder: string | null;
  people: DocumentPerson[];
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
  if (!(await mayBeRead(pool, document.category))) {
    return {
      status: "skipped",
      reason: NEVER_READ.includes(document.category)
        ? "les documents de santé ne partent jamais chez Claude"
        : "les papiers d'identité ne partent chez Claude que si tu l'as choisi dans Réglages › Documents",
    };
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

  // Claude ne peut proposer une catégorie que parmi celles qu'il a le droit de lire.
  const readIdentity = await mayBeRead(pool, "identite");
  const categories = CATEGORY_IDS.filter((c) => !NEVER_READ.includes(c) && (readIdentity || !READ_ON_REQUEST.includes(c)));
  // Claude choisit parmi les projets d'Alex et voit les sous-dossiers déjà utilisés : il range au même endroit.
  const [contexts, folders] = await Promise.all([listContexts(pool), folderNames(pool)]);
  const projects = contexts.map((c) => ({ id: c.id, label: c.label }));
  const projectIds = projects.map((p) => p.id);
  const schema = documentResultSchema(categories, projectIds);
  const { value } = await callClaudeJson(
    pool,
    deps,
    {
      purpose: "documents",
      system: documentSystemPrompt(categories),
      messages: [
        { role: "user", content: documentUserContent({ today, fileName: file.fileName, text: extracted.text, projects, folders }) },
      ],
      jsonSchema: documentJsonSchema(categories, projectIds),
      maxTokens: 2600,
      actor,
      itemId: documentId,
    },
    (raw) => schema.parse(raw),
  );

  await withTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO document_insights (document_item_id, summary_enc, facts_enc, suggested_document_date, suggested_expires_on, pages, prompt_version,
                                      suggested_category, suggested_context_id, suggested_folder, people_enc)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (document_item_id) DO UPDATE SET summary_enc = EXCLUDED.summary_enc, facts_enc = EXCLUDED.facts_enc,
         suggested_document_date = EXCLUDED.suggested_document_date, suggested_expires_on = EXCLUDED.suggested_expires_on,
         pages = EXCLUDED.pages, prompt_version = EXCLUDED.prompt_version, read_at = now(),
         suggested_category = EXCLUDED.suggested_category, suggested_context_id = EXCLUDED.suggested_context_id,
         suggested_folder = EXCLUDED.suggested_folder, people_enc = EXCLUDED.people_enc`,
      [
        documentId,
        sealText(deps.keyring, value.summary, INSIGHT_CONTEXT.summary(documentId)),
        sealText(deps.keyring, JSON.stringify(value.facts), INSIGHT_CONTEXT.facts(documentId)),
        value.documentDate,
        value.expiresOn,
        Math.max(1, Math.min(extracted.pages, 500)),
        DOCUMENT_PROMPT_VERSION,
        value.category,
        value.project,
        // Le même dossier écrit autrement (casse, accents) reste le même dossier.
        matchFolder(value.folder, folders),
        value.people.length ? sealText(deps.keyring, JSON.stringify(value.people), INSIGHT_CONTEXT.people(documentId)) : null,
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
  suggested_category: string | null;
  suggested_context_id: string | null;
  suggested_folder: string | null;
  people_enc: string | null;
  pages: number;
  read_at: Date;
};

/** Les colonnes d'une lecture, avec ou sans alias de table (la recherche joint d'autres tables). */
const insightColumns = (alias = "") => {
  const t = alias ? `${alias}.` : "";
  return `${t}document_item_id, ${t}summary_enc, ${t}facts_enc, ${t}suggested_document_date::text, ${t}suggested_expires_on::text,
  ${t}suggested_category, ${t}suggested_context_id, ${t}suggested_folder, ${t}people_enc, ${t}pages, ${t}read_at`;
};
const INSIGHT_SELECT = `SELECT ${insightColumns()} FROM document_insights`;

function toInsight(keyring: Keyring, r: InsightRow): DocumentInsight {
  return {
    documentId: r.document_item_id,
    summary: openText(keyring, r.summary_enc, INSIGHT_CONTEXT.summary(r.document_item_id)) ?? "",
    facts: JSON.parse(openText(keyring, r.facts_enc, INSIGHT_CONTEXT.facts(r.document_item_id)) ?? "[]") as DocumentInsight["facts"],
    suggestedDocumentDate: r.suggested_document_date,
    suggestedExpiresOn: r.suggested_expires_on,
    suggestedCategory: (CATEGORY_IDS as readonly string[]).includes(r.suggested_category ?? "") ? (r.suggested_category as Category) : null,
    suggestedContextId: r.suggested_context_id,
    suggestedFolder: r.suggested_folder,
    people: r.people_enc
      ? (JSON.parse(openText(keyring, r.people_enc, INSIGHT_CONTEXT.people(r.document_item_id)) ?? "[]") as DocumentPerson[])
      : [],
    pages: r.pages,
    readAt: r.read_at,
  };
}

export async function getDocumentInsight(db: Queryable, keyring: Keyring, documentId: string): Promise<DocumentInsight | null> {
  const row = (await db.query<InsightRow>(`${INSIGHT_SELECT} WHERE document_item_id = $1`, [documentId])).rows[0];
  return row ? toInsight(keyring, row) : null;
}

export type DocumentMatch = DocumentInsight & {
  title: string;
  category: Category;
  /** Où le document est rangé : l'assistant le dit, et s'en sert pour chercher (« mes papiers du club »). */
  project: string | null;
  folder: string | null;
};

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Les documents lus qui parlent de `query` (titre, résumé, faits), les plus
 * pertinents d'abord. Résumés et faits sont chiffrés : la recherche se fait
 * après déchiffrement, en mémoire (quelques centaines de documents au plus).
 */
export async function searchDocumentInsights(db: Queryable, keyring: Keyring, query: string, limit = 5): Promise<DocumentMatch[]> {
  const rows = (
    await db.query<InsightRow & { category: Category }>(
      `SELECT ${insightColumns("x")},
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
    // Le projet et le sous-dossier comptent aussi : « les papiers du club » retrouve ce qui y est rangé.
    const place = [document.contextLabel ?? "", document.folder ?? ""];
    const haystack = fold([title, insight.summary, ...place, ...insight.facts.flatMap((f) => [f.label, f.value])].join(" "));
    const score = words.length ? words.filter((w) => haystack.includes(w)).length : 1;
    if (score > 0) {
      scored.push({ match: { ...insight, title, category: r.category, project: document.contextLabel, folder: document.folder }, score });
    }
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
