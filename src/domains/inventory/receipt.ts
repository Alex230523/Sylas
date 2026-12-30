import type { Pool } from "../../lib/db";
import { withTransaction } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { localDate } from "../../lib/time";
import { callClaudeJson, type AiDeps } from "../../ai/gateway";
import { RECEIPT_JSON_SCHEMA, RECEIPT_SYSTEM_PROMPT, receiptResultSchema, receiptUserContent } from "../../ai/prompts/receipt";
import { getDocument, readVaultFile } from "../documents/documents";
import { pdfText } from "../documents/pdf-text";
import type { Category } from "../documents/format";
import { getObject, objectDocuments, updateObject } from "./objects";

/**
 * « Un ticket preuve d'achat sur un objet, et ça remplit tout » (30/12/2026, demande d'Alex) : un ticket ou une
 * facture en PDF, déjà relié à l'objet, est lu par Claude, et la fiche se complète.
 *
 * Les protections de la lecture des documents (ADR 0052) tiennent toutes : texte extrait sur place, masqué, encadré,
 * aucun outil ; une photo ou un scan sans texte ne part pas (on ne peut pas masquer une image) ; les papiers
 * d'identité et la santé ne partent jamais. Et la lecture ne **remplace** rien : seuls les champs vides de la fiche
 * sont remplis — ce qu'Alex a écrit lui-même reste.
 */
const MIN_TEXT_CHARS = 20;
// Un ticket n'est ni un papier d'identité ni un document de santé : ceux-là ne se lisent pas ici, quel que soit le réglage.
const NOT_A_RECEIPT: readonly Category[] = ["identite", "sante"];
// La garantie légale en Belgique, quand le document n'en dit pas plus (comme pour les commandes Amazon).
const LEGAL_WARRANTY_MONTHS = 24;

/** « 2026-01-31 » + 1 mois → « 2026-02-28 » : le dernier jour du mois quand le jour n'existe pas. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export const RECEIPT_FIELDS = {
  purchasedOn: "date d'achat",
  price: "prix",
  brand: "marque",
  model: "modèle",
  serial: "numéro de série",
  warrantyUntil: "fin de garantie",
} as const;
export type ReceiptField = keyof typeof RECEIPT_FIELDS;

export type ReceiptOutcome =
  | { status: "done"; filled: ReceiptField[]; kept: ReceiptField[]; merchant: string | null; legalWarranty: boolean }
  | { status: "not_found"; reason: string }
  | { status: "unreadable"; reason: string }
  | { status: "skipped"; reason: string };

export async function fillObjectFromReceipt(
  pool: Pool,
  deps: AiDeps,
  objectId: string,
  documentId: string,
  actor: Actor,
  today = localDate(),
): Promise<ReceiptOutcome> {
  const object = await getObject(pool, objectId);
  if (!object) throw new AppError("NOT_FOUND", "objet introuvable");
  // Seul un document qu'Alex a relié à cet objet est lu : pas n'importe quel document du coffre.
  if (!(await objectDocuments(pool, objectId)).some((d) => d.id === documentId)) {
    throw new AppError("NOT_FOUND", "ce document n'est pas relié à cet objet");
  }
  const document = await getDocument(pool, documentId, deps.keyring);
  if (!document || document.storage !== "vault") return { status: "unreadable", reason: "ce document n'est pas dans le coffre de SYLAS" };
  if (NOT_A_RECEIPT.includes(document.category)) {
    return { status: "skipped", reason: "les papiers d'identité et la santé ne partent jamais chez Claude" };
  }
  const file = await readVaultFile(pool, deps.keyring, documentId, actor);
  if (file.mimeType !== "application/pdf") {
    return {
      status: "unreadable",
      reason: "seuls les PDF sont lus (une photo n'est pas masquable avant envoi) : remplis la fiche à la main",
    };
  }
  let text: string;
  try {
    text = (await pdfText(file.bytes)).text;
  } catch {
    return { status: "unreadable", reason: "PDF illisible" };
  }
  if (text.replace(/\s/g, "").length < MIN_TEXT_CHARS) return { status: "unreadable", reason: "pas de texte dans ce PDF (un scan ?)" };

  const schema = receiptResultSchema(today);
  const { value } = await callClaudeJson(
    pool,
    deps,
    {
      purpose: "ticket",
      system: RECEIPT_SYSTEM_PROMPT,
      messages: [{ role: "user", content: receiptUserContent({ today, objectName: object.name, fileName: file.fileName, text }) }],
      jsonSchema: RECEIPT_JSON_SCHEMA,
      maxTokens: 600,
      actor,
      itemId: objectId,
    },
    (raw) => schema.parse(raw),
  );
  if (!value.found) return { status: "not_found", reason: "ce document ne semble pas parler de cet objet" };

  // La garantie écrite, sinon la garantie légale à partir de la date d'achat lue (ou de celle déjà sur la fiche).
  const boughtOn = object.purchasedOn ?? value.purchasedOn;
  const warrantyUntil = boughtOn ? addMonths(boughtOn, value.warrantyMonths ?? LEGAL_WARRANTY_MONTHS) : null;
  const read: Record<ReceiptField, string | number | null> = {
    purchasedOn: value.purchasedOn,
    price: value.price,
    brand: value.brand,
    model: value.model,
    serial: value.serial,
    warrantyUntil,
  };
  const current: Record<ReceiptField, unknown> = {
    purchasedOn: object.purchasedOn,
    price: object.priceCents,
    brand: object.brand,
    model: object.model,
    serial: object.serial,
    warrantyUntil: object.warrantyUntil,
  };
  const fields = Object.keys(RECEIPT_FIELDS) as ReceiptField[];
  const filled = fields.filter((f) => read[f] !== null && current[f] === null);
  const kept = fields.filter((f) => read[f] !== null && current[f] !== null);
  await withTransaction(pool, async (client) => {
    if (filled.length) await updateObject(client, objectId, Object.fromEntries(filled.map((f) => [f, read[f]])), actor);
    // Des noms de champs seulement : ni le vendeur, ni le prix, ni la date.
    await audit(client, {
      actor,
      action: "inventory.object_read_by_ai",
      target: objectId,
      details: { document: documentId, filled, kept },
    });
  });
  return {
    status: "done",
    filled,
    kept,
    merchant: value.merchant,
    legalWarranty: filled.includes("warrantyUntil") && value.warrantyMonths === null,
  };
}
