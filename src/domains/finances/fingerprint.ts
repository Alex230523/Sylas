import { createHash } from "node:crypto";
import type { ActualTransaction } from "./remote";

/**
 * Empreinte des champs lus dans Actual : une transaction inchangée n'est pas
 * réécrite à chaque synchro. À part de format.ts, qui sert aussi aux écrans,
 * parce qu'elle a besoin du module crypto de Node.
 */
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
