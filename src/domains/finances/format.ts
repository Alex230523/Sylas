import { createHash } from "node:crypto";
import type { ActualTransaction } from "./remote";

/**
 * Fonctions pures des finances : montants, mois, empreinte d'une transaction,
 * consentements bancaires. Montants en CENTIMES (entiers), comme Actual.
 */
const EURO = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });

/** 4250 → « 42,50 € » ; -4250 → « −42,50 € » (vrai signe moins). */
export function formatCents(cents: number | bigint | string): string {
  const value = Number(cents) / 100;
  return EURO.format(value).replace("-", "−");
}

/** Montant signé lisible : « +1 200,00 € » pour une entrée, « −42,50 € » pour une sortie. */
export function formatSignedCents(cents: number | bigint | string): string {
  const value = Number(cents);
  return value > 0 ? `+${formatCents(value)}` : formatCents(value);
}

/** « 12,30 » ou « 12.30 » ou « -5 » → centimes ; null si illisible. */
export function parseEuros(input: string): number | null {
  const clean = input.replace(/\s|€/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** Premier jour du mois d'une date AAAA-MM-JJ. */
export function monthOf(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** Mois AAAA-MM-01 décalé de `delta` mois. */
export function addMonths(month: string, delta: number): string {
  const [year, m] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/** Dernier jour d'un mois AAAA-MM-01. */
export function monthEnd(month: string): string {
  const next = addMonths(month, 1);
  const d = new Date(`${next}T12:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « novembre 2026 ». */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return `${MONTHS[m - 1]} ${year}`;
}

/** Titre de l'élément d'une transaction : bénéficiaire, sinon libellé de la banque, sinon note. */
export function transactionTitle(tx: Pick<ActualTransaction, "payee" | "importedPayee" | "notes">): string {
  const title = (tx.payee || tx.importedPayee || tx.notes || "Transaction").replace(/\s+/g, " ").trim();
  return title.slice(0, 500) || "Transaction";
}

/** Empreinte des champs lus dans Actual : une transaction inchangée n'est pas réécrite. */
export function transactionFingerprint(tx: ActualTransaction): string {
  const fields = [
    tx.accountId,
    tx.parentId,
    tx.date,
    tx.amount,
    tx.payee,
    tx.importedPayee,
    tx.notes,
    tx.categoryId,
    tx.transfer,
    tx.startingBalance,
    tx.cleared,
    tx.reconciled,
  ];
  return createHash("sha256").update(JSON.stringify(fields)).digest("base64url").slice(0, 32);
}

/** Fin d'un consentement bancaire (AAAA-MM-JJ) : date donnée + durée. */
export function consentExpiry(givenOn: string, days: number): string {
  const d = new Date(`${givenOn}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** États de la synchro bancaire donnés par Actual, en français. */
export const BANK_SYNC_STATUS_LABELS: Record<string, string> = {
  ok: "à jour",
  pending: "en cours",
  "sync-requested": "demandée",
  failed: "en échec",
  "reauth-required": "consentement à renouveler",
  "attention-required": "à vérifier dans Actual",
  "rate-limit-exceeded": "trop de demandes (la banque limite)",
  "timed-out": "banque trop lente",
  "account-missing": "compte introuvable à la banque",
  "not-configured": "pas configurée",
};

export function bankSyncStatusLabel(status: string | null): string {
  if (!status) return "—";
  return BANK_SYNC_STATUS_LABELS[status] ?? status;
}

/** Fournisseurs de synchro bancaire d'Actual, en clair. */
export function bankSyncSourceLabel(source: string | null): string {
  if (!source) return "saisie ou fichiers";
  if (source === "enablebanking") return "Enable Banking";
  if (source === "goCardless") return "GoCardless";
  if (source === "simpleFin") return "SimpleFIN";
  return source;
}

/** Une transaction attend-elle une catégorie ? (pas un virement, ni un solde d'ouverture, ni un compte hors budget) */
export function needsCategory(tx: { categoryId: string | null; transfer: boolean; startingBalance: boolean }, offBudget: boolean): boolean {
  return !tx.categoryId && !tx.transfer && !tx.startingBalance && !offBudget;
}
