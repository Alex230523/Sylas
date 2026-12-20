import { createHash } from "node:crypto";
import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate } from "../../lib/time";
import {
  countProposed,
  countToCheck,
  DATE_FIELDS,
  effectiveItems,
  emptyFields,
  extractCoverage,
  FIELD_NAMES,
  fold,
  keepChecked,
  LIST_FIELDS,
  sameContract,
  SCALAR_FIELDS,
  type Citation,
  type CoverageFields,
  type CoverageKind,
  type EffectiveItem,
  type FieldName,
  type ListFieldName,
  type ScalarFieldName,
} from "./coverage-extract";
import { getDocument, readVaultFile, updateDocument, type DocumentRecord } from "./documents";
import { pdfPages } from "./pdf-text";
import { openText, sealText } from "./secure";

/**
 * Fiche de couverture d'un contrat (plan unique 37) : organisme, période,
 * garanties, exclusions, justificatifs, procédure et délais d'une mutuelle ou
 * d'une assurance, lus SUR PLACE dans un PDF du coffre (aucune IA, aucun
 * réseau), puis vérifiés par Alex. Chaque valeur lue garde sa page et sa
 * ligne. Rien n'est daté ni rappelé tant qu'Alex n'a pas vérifié la date.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export const COVERAGE_CONTEXT = (documentId: string) => `document:${documentId}:coverage`;

export type Stored = {
  fields: CoverageFields;
  pages: number;
  illegiblePages: number[];
  /** Empreinte du fichier lu (SHA-256) : reconnaît le même fichier déposé deux fois. */
  fileHash: string | null;
  /** Pourquoi la saisie est à la main (extraction interdite, choix d'Alex), s'il y a lieu. */
  manualReason: string | null;
  /** Plan unique 38 : fiche née d'un contrat de travail, les lignes qui mentionnent l'assurance et les annexes citées. */
  mentions?: Citation[];
  annexesRequested?: { label: string; citation: Citation }[];
};

export type CoverageOrigin = "document" | "employment";
export type CoverageActivation = "pending" | "active" | "ended";

export type Row = {
  document_item_id: string;
  kind: CoverageKind;
  read_status: "done" | "unreadable" | "manual";
  base_document_id: string | null;
  origin: CoverageOrigin;
  activation: CoverageActivation;
  annex_document_id: string | null;
  data_enc: string;
  updated_at: Date;
};

export type ExtractionPolicy = { allowed: true } | { allowed: false; reason: string };

/**
 * La lecture se fait sur la machine de SYLAS : rien ne part. Elle reste
 * interdite là où SYLAS devrait aller chercher le fichier ailleurs ou le
 * regarder autrement que comme du texte ; la saisie à la main prend alors le relais.
 */
export function extractionPolicy(document: Pick<DocumentRecord, "storage" | "category" | "mimeType">): ExtractionPolicy {
  if (document.category === "identite") return { allowed: false, reason: "un papier d'identité n'est jamais analysé" };
  if (document.storage !== "vault") {
    return { allowed: false, reason: "le fichier est dans Paperless : SYLAS ne le rapatrie pas pour le lire" };
  }
  if (document.mimeType !== "application/pdf") {
    return { allowed: false, reason: "une photo ne se lit pas sur place (pas de reconnaissance de texte)" };
  }
  return { allowed: true };
}

export function readRow(keyring: Keyring, row: Row): Stored {
  return JSON.parse(openText(keyring, row.data_enc, COVERAGE_CONTEXT(row.document_item_id))!) as Stored;
}

async function rows(db: Queryable): Promise<Row[]> {
  return (
    await db.query<Row>(
      `SELECT c.document_item_id, c.kind, c.read_status, c.base_document_id, c.origin, c.activation, c.annex_document_id,
              c.data_enc, c.updated_at
         FROM document_coverages c JOIN items i ON i.id = c.document_item_id
        WHERE i.archived_at IS NULL
        ORDER BY c.created_at`,
    )
  ).rows;
}

export async function lockRow(db: Queryable, documentId: string): Promise<Row | undefined> {
  return (
    await db.query<Row>(
      `SELECT document_item_id, kind, read_status, base_document_id, origin, activation, annex_document_id, data_enc, updated_at
         FROM document_coverages WHERE document_item_id = $1 FOR UPDATE`,
      [documentId],
    )
  ).rows[0];
}

export async function write(
  db: Queryable,
  keyring: Keyring,
  documentId: string,
  kind: CoverageKind,
  readStatus: Row["read_status"],
  data: Stored,
): Promise<void> {
  await db.query(
    `INSERT INTO document_coverages (document_item_id, kind, read_status, data_enc) VALUES ($1, $2, $3, $4)
     ON CONFLICT (document_item_id) DO UPDATE SET kind = EXCLUDED.kind, read_status = EXCLUDED.read_status,
            data_enc = EXCLUDED.data_enc, updated_at = now()`,
    [documentId, kind, readStatus, sealText(keyring, JSON.stringify(data), COVERAGE_CONTEXT(documentId))],
  );
}

type ChangeAction =
  "analyzed" | "manual" | "updated" | "confirmed" | "linked" | "unlinked" | "end_applied" | "deleted" | "activated" | "ended";

export async function changed(db: Queryable, actor: Actor, documentId: string, action: ChangeAction, toCheck: number): Promise<void> {
  // Des nombres et un verbe : jamais une garantie, un organisme ni une date.
  await emitEvent(db, { type: "document.coverage_changed", actor, itemId: documentId, payload: { action, toCheck } });
}

async function documentOrFail(db: Queryable, keyring: Keyring, documentId: string): Promise<DocumentRecord> {
  const document = await getDocument(db, documentId, keyring);
  if (!document) throw new AppError("NOT_FOUND", "document introuvable");
  return document;
}

/**
 * Lit le contrat sur place et propose les valeurs. Une nouvelle lecture ne
 * touche pas aux valeurs déjà vérifiées ou saisies.
 */
export async function analyzeCoverage(
  db: Queryable,
  keyring: Keyring,
  documentId: string,
  actor: Actor,
  meta: Meta = {},
): Promise<{ status: "done" | "unreadable"; toCheck: number }> {
  return withTransaction(db, async (client) => {
    const document = await documentOrFail(client, keyring, documentId);
    const policy = extractionPolicy(document);
    if (!policy.allowed) throw new AppError("FORBIDDEN", `lecture impossible : ${policy.reason}. Saisis les valeurs à la main.`);
    const file = await readVaultFile(client, keyring, documentId, actor, meta);
    let texts: string[];
    let pages: number;
    try {
      ({ texts, pages } = await pdfPages(file.bytes));
    } catch {
      texts = [];
      pages = 0;
    }
    const extraction = extractCoverage(texts);
    const previous = await lockRow(client, documentId);
    const before = previous ? readRow(keyring, previous) : null;
    const fields = keepChecked(before?.fields ?? null, extraction.fields);
    const status = extraction.unreadable ? "unreadable" : "done";
    await write(client, keyring, documentId, extraction.kind, status, {
      fields,
      pages,
      illegiblePages: extraction.illegiblePages,
      fileHash: createHash("sha256").update(file.bytes).digest("hex"),
      manualReason: extraction.unreadable ? "aucun texte lisible dans ce PDF (un scan ?)" : null,
    });
    const toCheck = countToCheck(fields);
    await changed(client, actor, documentId, "analyzed", toCheck);
    await audit(client, {
      actor,
      action: "documents.coverage_analyzed",
      target: documentId,
      details: { category: document.category, pages, unreadable: extraction.unreadable },
      ...meta,
    });
    return { status, toCheck };
  });
}

/** Ouvre une fiche à remplir à la main (extraction interdite, ou par choix). */
export async function startManualCoverage(
  db: Queryable,
  keyring: Keyring,
  documentId: string,
  kind: CoverageKind,
  actor: Actor,
): Promise<void> {
  await withTransaction(db, async (client) => {
    const document = await documentOrFail(client, keyring, documentId);
    if (await lockRow(client, documentId)) throw new AppError("CONFLICT", "ce document a déjà une fiche de couverture");
    const policy = extractionPolicy(document);
    await write(client, keyring, documentId, kind, "manual", {
      fields: emptyFields(),
      pages: 0,
      illegiblePages: [],
      fileHash: null,
      manualReason: policy.allowed ? "saisie choisie à la place de la lecture" : policy.reason,
    });
    await changed(client, actor, documentId, "manual", FIELD_NAMES.length);
  });
}

const scalarValue = z.string().trim().max(2000);
export const coverageFieldSchema = z.object({
  documentId: z.uuid(),
  field: z.enum(FIELD_NAMES),
  /** Un texte pour un champ simple (AAAA-MM-JJ pour une date), une liste pour garanties, exclusions, justificatifs, délais ; vide = à vérifier. */
  value: z.union([scalarValue.nullable(), z.array(z.string().trim().min(1).max(500)).max(30)]),
});

/** Corrige ou saisit un champ : il devient « saisi ». Une ligne gardée telle quelle garde sa source. */
export async function setCoverageField(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof coverageFieldSchema>,
  actor: Actor,
): Promise<void> {
  const { documentId, field, value } = coverageFieldSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    if (!row) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    const data = readRow(keyring, row);
    if ((LIST_FIELDS as readonly string[]).includes(field)) {
      if (!Array.isArray(value)) throw new AppError("INVALID_INPUT", "une liste est attendue");
      const name = field as ListFieldName;
      const before = data.fields[name].items;
      const items = value.map((text) => ({ text, citation: before.find((i) => i.text === text)?.citation ?? null }));
      data.fields[name] = items.length ? { items, status: "manual", reason: null } : { items: [], status: "to_check", reason: "absent" };
    } else {
      if (Array.isArray(value)) throw new AppError("INVALID_INPUT", "une seule valeur est attendue");
      const name = field as ScalarFieldName;
      const text = value || null;
      if (text && DATE_FIELDS.includes(name) && !isLocalDate(text))
        throw new AppError("INVALID_INPUT", "date attendue au format AAAA-MM-JJ");
      const current = data.fields[name];
      // Choisir une des valeurs lues garde sa page et son extrait.
      const source = [
        ...current.candidates.filter((c) => c.value === text).map((c) => c.citation),
        ...(current.value === text ? current.citations : []),
      ];
      data.fields[name] = text
        ? { value: text, status: "manual", reason: null, citations: source, candidates: [] }
        : { value: null, status: "to_check", reason: "absent", citations: [], candidates: [] };
    }
    await write(client, keyring, documentId, row.kind, row.read_status, data);
    await changed(client, actor, documentId, "updated", countToCheck(data.fields));
  });
}

export const coverageConfirmSchema = z.object({ documentId: z.uuid(), field: z.enum(FIELD_NAMES) });

/** Alex a relu la valeur proposée contre sa page : elle devient « vérifiée ». */
export async function confirmCoverageField(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof coverageConfirmSchema>,
  actor: Actor,
): Promise<void> {
  const { documentId, field } = coverageConfirmSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    if (!row) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    const data = readRow(keyring, row);
    const current = data.fields[field];
    if (current.status !== "proposed") {
      throw new AppError("CONFLICT", "seule une valeur proposée se confirme : une valeur à vérifier se saisit");
    }
    (data.fields as Record<FieldName, (typeof data.fields)[FieldName]>)[field] = { ...current, status: "confirmed" };
    await write(client, keyring, documentId, row.kind, row.read_status, data);
    await changed(client, actor, documentId, "confirmed", countToCheck(data.fields));
  });
}

export const coverageLinkSchema = z.object({ documentId: z.uuid(), baseDocumentId: z.uuid().nullable() });

/** Rattache un avenant à son contrat (ou l'en détache). */
export async function linkAmendment(db: Queryable, input: z.input<typeof coverageLinkSchema>, actor: Actor): Promise<void> {
  const { documentId, baseDocumentId } = coverageLinkSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    if (!row) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    if (row.kind !== "amendment") throw new AppError("INVALID_INPUT", "seul un avenant se rattache à un contrat");
    if (baseDocumentId) {
      const base = (
        await client.query<{ kind: CoverageKind }>(`SELECT kind FROM document_coverages WHERE document_item_id = $1`, [baseDocumentId])
      ).rows[0];
      if (!base || base.kind !== "contract" || baseDocumentId === documentId) {
        throw new AppError("INVALID_INPUT", "un avenant se rattache à la fiche d'un contrat");
      }
    }
    await client.query(`UPDATE document_coverages SET base_document_id = $2, updated_at = now() WHERE document_item_id = $1`, [
      documentId,
      baseDocumentId,
    ]);
    await changed(client, actor, documentId, baseDocumentId ? "linked" : "unlinked", 0);
  });
}

export const coverageKindSchema = z.object({ documentId: z.uuid(), kind: z.enum(["contract", "amendment"]) });

/** Corrige la nature (contrat ou avenant) quand la lecture s'est trompée. */
export async function setCoverageKind(db: Queryable, input: z.input<typeof coverageKindSchema>, actor: Actor): Promise<void> {
  const { documentId, kind } = coverageKindSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    if (!row) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    await client.query(
      `UPDATE document_coverages SET kind = $2, base_document_id = CASE WHEN $2 = 'contract' THEN NULL ELSE base_document_id END,
              updated_at = now() WHERE document_item_id = $1`,
      [documentId, kind],
    );
    // Un contrat devenu avenant ne garde pas d'avenants à lui.
    if (kind === "amendment")
      await client.query(`UPDATE document_coverages SET base_document_id = NULL WHERE base_document_id = $1`, [documentId]);
    await changed(client, actor, documentId, "updated", 0);
  });
}

/**
 * Pose la fin de couverture comme échéance du document (son rappel existe
 * déjà dans Documents) — seulement si Alex l'a vérifiée ou saisie : jamais
 * sur une supposition.
 */
export async function applyCoverageEnd(db: Queryable, keyring: Keyring, documentId: string, actor: Actor): Promise<string> {
  if (!z.uuid().safeParse(documentId).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    if (!row) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    const end = readRow(keyring, row).fields.periodEnd;
    if (!end.value || (end.status !== "confirmed" && end.status !== "manual")) {
      throw new AppError("CONFLICT", "la fin de couverture n'est pas vérifiée : vérifie-la ou saisis-la d'abord");
    }
    await updateDocument(client, keyring, documentId, { expiresOn: end.value }, actor);
    await changed(client, actor, documentId, "end_applied", 0);
    return end.value;
  });
}

export async function deleteCoverage(db: Queryable, documentId: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(documentId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM document_coverages WHERE document_item_id = $1`, [documentId]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND");
    await changed(client, actor, documentId, "deleted", 0);
    await audit(client, { actor, action: "documents.coverage_deleted", target: documentId, details: {}, ...meta });
  });
}

// ── Lecture (zone protégée : avec le trousseau) ──────────────────────────

export type CoverageSummary = {
  documentId: string;
  title: string;
  kind: CoverageKind;
  readStatus: Row["read_status"];
  insurer: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  toCheck: number;
  /** Lues, pas encore relues : à ne pas prendre pour vérifiées. */
  proposed: number;
  baseDocumentId: string | null;
  origin: CoverageOrigin;
  activation: CoverageActivation;
  annexDocumentId: string | null;
};

/** Ce qu'une demande de remboursement peut citer : seulement des lignes vérifiées ou saisies par Alex. */
export type VerifiedTerms = {
  /** D'où viennent ces lignes : la fiche elle-même, ou l'annexe reliée (contrat de travail). */
  source: "own" | "annex";
  guarantees: string[];
  proofs: string[];
  deadlines: string[];
};

export type Coverage = CoverageSummary & {
  fields: CoverageFields;
  pages: number;
  illegiblePages: number[];
  manualReason: string | null;
  /** Autres fiches qui semblent être le même document (même fichier, ou même contrat à la même date). */
  duplicates: { documentId: string; title: string; reason: "same_file" | "same_contract" }[];
  /** Avenant sans contrat : la fiche de contrat au même numéro, à rattacher d'un geste. */
  baseSuggestion: { documentId: string; title: string } | null;
  base: { documentId: string; title: string } | null;
  /** Contrat : ses avenants rattachés, et ce que deviennent ses listes une fois ceux-ci appliqués. */
  amendments: { documentId: string; title: string; effectiveOn: string | null }[];
  effective: Record<ListFieldName, EffectiveItem[]> | null;
  contracts: { documentId: string; title: string }[];
  /** Contrat de travail : les lignes qui mentionnent l'assurance, les annexes citées, l'annexe reliée. */
  mentions: Citation[];
  annexesRequested: { label: string; citation: Citation }[];
  annex: { documentId: string; title: string } | null;
  annexCandidates: { documentId: string; title: string }[];
  verified: VerifiedTerms;
};

const usable = (field: CoverageFields[ListFieldName]) =>
  field.status === "confirmed" || field.status === "manual" ? field.items.map((i) => i.text) : [];

/** Les lignes vérifiées qui comptent pour une demande : celles de l'annexe pour un contrat de travail qui en a une. */
export function verifiedTerms(own: CoverageFields, annex: CoverageFields | null): VerifiedTerms {
  const fields = annex ?? own;
  return {
    source: annex ? "annex" : "own",
    guarantees: usable(fields.guarantees),
    proofs: usable(fields.proofs),
    deadlines: usable(fields.deadlines),
  };
}

async function titles(db: Queryable, keyring: Keyring, ids: readonly string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const id of ids) {
    const document = await getDocument(db, id, keyring);
    if (document) map.set(id, document.title);
  }
  return map;
}

function summary(row: Row, data: Stored, title: string): CoverageSummary {
  return {
    documentId: row.document_item_id,
    title,
    kind: row.kind,
    readStatus: row.read_status,
    insurer: data.fields.insurer.value,
    periodStart: data.fields.periodStart.value,
    periodEnd: data.fields.periodEnd.value,
    toCheck: countToCheck(data.fields),
    proposed: countProposed(data.fields),
    baseDocumentId: row.base_document_id,
    origin: row.origin,
    activation: row.activation,
    annexDocumentId: row.annex_document_id,
  };
}

export async function listCoverages(db: Queryable, keyring: Keyring): Promise<CoverageSummary[]> {
  const all = await rows(db);
  const names = await titles(
    db,
    keyring,
    all.map((r) => r.document_item_id),
  );
  return all.map((r) => summary(r, readRow(keyring, r), names.get(r.document_item_id) ?? "Document"));
}

export async function getCoverage(db: Queryable, keyring: Keyring, documentId: string): Promise<Coverage | null> {
  if (!z.uuid().safeParse(documentId).success) return null;
  const all = await rows(db);
  const row = all.find((r) => r.document_item_id === documentId);
  if (!row) return null;
  const decoded = new Map(all.map((r) => [r.document_item_id, readRow(keyring, r)]));
  const names = await titles(
    db,
    keyring,
    all.map((r) => r.document_item_id),
  );
  const title = (id: string) => names.get(id) ?? "Document";
  const data = decoded.get(documentId)!;
  const others = all.filter((r) => r.document_item_id !== documentId);

  const duplicates: Coverage["duplicates"] = [];
  for (const other of others) {
    const o = decoded.get(other.document_item_id)!;
    if (data.fileHash && o.fileHash === data.fileHash)
      duplicates.push({ documentId: other.document_item_id, title: title(other.document_item_id), reason: "same_file" });
    else if (sameContract(data.fields, row.kind, o.fields, other.kind)) {
      duplicates.push({ documentId: other.document_item_id, title: title(other.document_item_id), reason: "same_contract" });
    }
  }

  const number = (f: CoverageFields) => (f.contractNumber.value ? fold(f.contractNumber.value).replace(/[\s.-]/g, "") : null);
  const contracts = others.filter((r) => r.kind === "contract");
  const suggestion =
    row.kind === "amendment" && !row.base_document_id && number(data.fields)
      ? contracts.find((r) => number(decoded.get(r.document_item_id)!.fields) === number(data.fields))
      : undefined;

  const amendmentRows = row.kind === "contract" ? others.filter((r) => r.base_document_id === documentId) : [];
  const amendments = amendmentRows.map((r) => ({
    documentId: r.document_item_id,
    title: title(r.document_item_id),
    effectiveOn: decoded.get(r.document_item_id)!.fields.periodStart.value,
  }));
  const effective = amendmentRows.length
    ? (Object.fromEntries(
        LIST_FIELDS.map((name) => [
          name,
          effectiveItems(
            data.fields[name].items,
            amendmentRows.map((r) => ({
              documentId: r.document_item_id,
              effectiveOn: decoded.get(r.document_item_id)!.fields.periodStart.value,
              items: decoded.get(r.document_item_id)!.fields[name].items,
            })),
          ),
        ]),
      ) as Record<ListFieldName, EffectiveItem[]>)
    : null;

  return {
    ...summary(row, data, title(documentId)),
    fields: data.fields,
    pages: data.pages,
    illegiblePages: data.illegiblePages,
    manualReason: data.manualReason,
    duplicates,
    baseSuggestion: suggestion ? { documentId: suggestion.document_item_id, title: title(suggestion.document_item_id) } : null,
    base: row.base_document_id ? { documentId: row.base_document_id, title: title(row.base_document_id) } : null,
    amendments,
    effective,
    contracts: contracts.map((r) => ({ documentId: r.document_item_id, title: title(r.document_item_id) })),
    mentions: data.mentions ?? [],
    annexesRequested: data.annexesRequested ?? [],
    annex: row.annex_document_id ? { documentId: row.annex_document_id, title: title(row.annex_document_id) } : null,
    annexCandidates: others
      .filter((r) => r.origin === "document")
      .map((r) => ({ documentId: r.document_item_id, title: title(r.document_item_id) })),
    verified: verifiedTerms(data.fields, row.annex_document_id ? (decoded.get(row.annex_document_id)?.fields ?? null) : null),
  };
}

/** Le texte d'une page, pour relire un extrait dans son contexte (zone protégée ; l'ouverture est notée à l'audit). */
export async function coveragePageText(
  db: Queryable,
  keyring: Keyring,
  documentId: string,
  page: number,
  actor: Actor,
  meta: Meta = {},
): Promise<{ text: string; pages: number }> {
  const document = await documentOrFail(db, keyring, documentId);
  if (!extractionPolicy(document).allowed) throw new AppError("NOT_FOUND");
  const file = await readVaultFile(db, keyring, documentId, actor, meta);
  const { texts, pages } = await pdfPages(file.bytes);
  if (!Number.isInteger(page) || page < 1 || page > texts.length) throw new AppError("NOT_FOUND", "page introuvable");
  return { text: texts[page - 1]!, pages };
}

export { SCALAR_FIELDS, LIST_FIELDS, FIELD_NAMES };
