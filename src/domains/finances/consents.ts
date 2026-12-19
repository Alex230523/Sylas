import type { Queryable } from "../../lib/db";
import { consentExpiry } from "./format";

/**
 * Accès bancaires (consentements PSD2) des comptes reliés dans Actual : ce
 * dont la règle « Consentements bancaires » (src/automations/finance-reminders.ts)
 * a besoin, sans qu'elle lise les tables du module.
 */
export type LinkedAccount = {
  connectorId: string;
  remoteId: string;
  name: string;
  budgetName: string | null;
  /** Fin de l'accès (AAAA-MM-JJ), si Alex a noté la date du consentement. */
  expiresOn: string | null;
  /** Durée d'un consentement de cette banque, en jours (90 par défaut, 180 chez beaucoup de banques belges). */
  consentDays: number;
  /** Fin déjà rappelée par une tâche (une seule tâche par consentement). */
  remindedFor: string | null;
  /** État donné par Actual (« reauth-required » : la banque demande un nouveau consentement). */
  bankSyncStatus: string | null;
};

/** Comptes ouverts, reliés à une banque, des budgets suivis et actifs. */
export async function linkedAccounts(db: Queryable): Promise<LinkedAccount[]> {
  const rows = (
    await db.query<{
      connector_id: string;
      remote_id: string;
      name: string;
      budget_name: string | null;
      consent_given_on: string | null;
      consent_days: number;
      consent_reminded_for: string | null;
      bank_sync_status: string | null;
    }>(
      `SELECT a.connector_id, a.remote_id, a.name, c.config->>'budgetName' AS budget_name, a.consent_given_on::text,
              a.consent_days, a.consent_reminded_for::text, a.bank_sync_status
         FROM finance_accounts a JOIN connectors c ON c.id = a.connector_id AND c.enabled
        WHERE a.bank_sync_source IS NOT NULL AND NOT a.closed
        ORDER BY a.connector_id, a.position, a.name`,
    )
  ).rows;
  return rows.map((r) => ({
    connectorId: r.connector_id,
    remoteId: r.remote_id,
    name: r.name,
    budgetName: r.budget_name,
    expiresOn: r.consent_given_on ? consentExpiry(r.consent_given_on, r.consent_days) : null,
    consentDays: r.consent_days,
    remindedFor: r.consent_reminded_for,
    bankSyncStatus: r.bank_sync_status,
  }));
}

/** Note qu'une tâche a été créée pour cette fin d'accès (pas une seconde). */
export async function markConsentReminded(db: Queryable, connectorId: string, remoteId: string, expiresOn: string): Promise<void> {
  await db.query(`UPDATE finance_accounts SET consent_reminded_for = $3 WHERE connector_id = $1 AND remote_id = $2`, [
    connectorId,
    remoteId,
    expiresOn,
  ]);
}
