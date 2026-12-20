import { createHash } from "node:crypto";
import type { Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import type { Citation } from "./coverage-extract";
import { employmentInsuranceHint } from "./employment-insurance";
import type { Category } from "./format";
import { pdfPages } from "./pdf-text";
import { openText, sealText } from "./secure";

/**
 * Au dépôt d'un PDF au coffre (plan unique 38) : SYLAS regarde, sur place,
 * si c'est un contrat de travail qui mentionne une assurance collective. Il
 * ne note qu'une proposition ; rien n'est couvert, rien n'est daté.
 */
export const HINT_CONTEXT = (documentId: string) => `document:${documentId}:coverage-hint`;

/** Les catégories où un contrat de travail peut se ranger ; jamais l'identité ni la santé. */
const LOOKED_AT: readonly Category[] = ["contrat", "administratif", "autre"];

export type StoredHint = {
  mentions: Citation[];
  annexes: { label: string; citation: Citation }[];
  fileHash: string;
  /** Document au même fichier, déjà relevé (doublon de dépôt). */
  duplicateOf: string | null;
};

export function readHint(keyring: Keyring, documentId: string, dataEnc: string): StoredHint {
  return JSON.parse(openText(keyring, dataEnc, HINT_CONTEXT(documentId))!) as StoredHint;
}

/** Appelée dans la transaction du dépôt. Ne lève jamais : un PDF illisible n'empêche pas de ranger. */
export async function noteEmploymentHint(
  db: Queryable,
  keyring: Keyring,
  documentId: string,
  bytes: Buffer,
  mimeType: string,
  category: Category,
  actor: Actor,
): Promise<void> {
  if (mimeType !== "application/pdf" || !LOOKED_AT.includes(category)) return;
  let texts: string[];
  try {
    ({ texts } = await pdfPages(bytes));
  } catch {
    return;
  }
  const hint = employmentInsuranceHint(texts);
  if (!hint) return;
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  const others = (await db.query<{ document_item_id: string; data_enc: string }>(`SELECT document_item_id, data_enc FROM coverage_hints`))
    .rows;
  const duplicateOf = others.find((o) => readHint(keyring, o.document_item_id, o.data_enc).fileHash === fileHash)?.document_item_id ?? null;
  const data: StoredHint = { ...hint, fileHash, duplicateOf };
  await db.query(`INSERT INTO coverage_hints (document_item_id, status, data_enc) VALUES ($1, $2, $3)`, [
    documentId,
    duplicateOf ? "duplicate" : "proposed",
    sealText(keyring, JSON.stringify(data), HINT_CONTEXT(documentId)),
  ]);
  await emitEvent(db, {
    type: "document.coverage_hint",
    actor,
    itemId: documentId,
    payload: { status: duplicateOf ? "duplicate" : "proposed", annexes: hint.annexes.length },
  });
}
