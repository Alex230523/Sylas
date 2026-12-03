import type { Actor } from "../lib/audit/audit";
import { withTransaction, type Queryable } from "../lib/db";
import { addDays } from "../lib/time";
import { createTask } from "../domains/tasks/tasks";
import { consentExpiry, monthLabel } from "../domains/finances/format";
import { fiscalRemindersDue } from "../domains/finances/fiscal";

/**
 * Règles des finances (lot 4), appelées par builtin.ts :
 * - « Consentements bancaires » : une tâche 14 jours avant la fin du
 *   consentement donné à la banque (date notée par Alex), et une quand Actual
 *   dit qu'un compte doit être relié à nouveau ;
 * - « Revue mensuelle des finances » : la tâche de 20 minutes du début de mois ;
 * - « Rappels fiscaux » : attestations, déclaration, épargne-pension.
 *
 * Chaque tâche a un identifiant stable (source « automation ») : jamais deux
 * fois la même, même si la règle tourne chaque jour.
 */
export const CONSENT_NOTICE_DAYS = 14;

async function exists(db: Queryable, externalId: string): Promise<boolean> {
  return Boolean((await db.query(`SELECT 1 FROM items WHERE source = 'automation' AND external_id = $1`, [externalId])).rowCount);
}

type LinkedAccount = {
  connector_id: string;
  remote_id: string;
  name: string;
  budget_name: string | null;
  consent_given_on: string | null;
  consent_days: number;
  consent_reminded_for: string | null;
  bank_sync_status: string | null;
};

export async function createConsentTasks(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const accounts = (
    await db.query<LinkedAccount>(
      `SELECT a.connector_id, a.remote_id, a.name, c.config->>'budgetName' AS budget_name, a.consent_given_on::text,
              a.consent_days, a.consent_reminded_for::text, a.bank_sync_status
         FROM finance_accounts a JOIN connectors c ON c.id = a.connector_id AND c.enabled
        WHERE a.bank_sync_source IS NOT NULL AND NOT a.closed
        ORDER BY a.connector_id, a.position, a.name`,
    )
  ).rows;
  const created: string[] = [];
  for (const account of accounts) {
    const where = `${account.name}${account.budget_name ? ` (${account.budget_name})` : ""}`;
    const tasks: { externalId: string; title: string; notes: string; dueOn: string; importance: number; remindedFor?: string }[] = [];

    if (account.consent_given_on) {
      const expiresOn = consentExpiry(account.consent_given_on, account.consent_days);
      if (expiresOn <= addDays(today, CONSENT_NOTICE_DAYS) && account.consent_reminded_for !== expiresOn) {
        tasks.push({
          externalId: `consentement:${account.connector_id}:${account.remote_id}:${expiresOn}`,
          title: `Renouveler l'accès bancaire : ${where}`,
          notes:
            `Le consentement donné à la banque ${expiresOn < today ? "a expiré" : "expire"} le ${expiresOn}. ` +
            "Dans Actual : ouvre le compte, puis « Relier à nouveau » (Enable Banking). " +
            "Note ensuite la nouvelle date dans Réglages › Finances.",
          // Deux jours avant la fin, ou aujourd'hui si c'est déjà plus tard.
          dueOn: [today, addDays(expiresOn, -2)].sort()[1]!,
          importance: expiresOn <= addDays(today, 3) ? 3 : 2,
          remindedFor: expiresOn,
        });
      }
    }
    if (account.bank_sync_status === "reauth-required") {
      tasks.push({
        externalId: `reconnexion:${account.connector_id}:${account.remote_id}:${today.slice(0, 7)}`,
        title: `Relier à nouveau le compte : ${where}`,
        notes:
          "Actual dit que la banque demande un nouveau consentement : plus aucune transaction n'arrive. " +
          "Dans Actual : ouvre le compte, puis « Relier à nouveau » (Enable Banking), et note la date dans Réglages › Finances.",
        dueOn: today,
        importance: 3,
      });
    }

    for (const task of tasks) {
      if (await exists(db, task.externalId)) continue;
      created.push(task.externalId);
      if (dryRun) continue;
      await withTransaction(db, async (client) => {
        await createTask(
          client,
          {
            title: task.title.slice(0, 500),
            notes: task.notes,
            contextId: "perso",
            dueOn: task.dueOn,
            importance: task.importance,
            estimateMinutes: 10,
            source: "automation",
            externalId: task.externalId,
          },
          actor,
        );
        if (task.remindedFor) {
          await client.query(`UPDATE finance_accounts SET consent_reminded_for = $3 WHERE connector_id = $1 AND remote_id = $2`, [
            account.connector_id,
            account.remote_id,
            task.remindedFor,
          ]);
        }
      });
    }
  }
  return created;
}

/**
 * Tâche « Revue des finances » du mois écoulé, créée dans les sept premiers
 * jours du mois (une seule par mois), avec ce qui attend Alex.
 */
export async function createMonthlyReviewTask(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string | null> {
  if (Number(today.slice(8, 10)) > 7) return null;
  const budgets = Number(
    (await db.query<{ n: string }>(`SELECT count(*) AS n FROM connectors WHERE kind = 'actual-budget' AND enabled`)).rows[0]?.n ?? 0,
  );
  if (!budgets) return null;
  const current = `${today.slice(0, 7)}-01`;
  const previous = addDays(current, -1).slice(0, 7);
  const externalId = `revue-finances:${previous}`;
  if (await exists(db, externalId)) return null;
  if (dryRun) return externalId;

  const counts = (
    await db.query<{ to_classify: string; auto: string }>(
      `SELECT (SELECT count(*) FROM finance_transactions t
                 LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
                WHERE t.category_remote_id IS NULL AND NOT t.transfer AND NOT t.starting_balance
                  AND NOT coalesce(a.off_budget, false)) AS to_classify,
              (SELECT count(*) FROM finance_transactions
                WHERE category_source = 'claude' AND suggestion_status = 'applied'
                  AND suggested_at >= $1::date AND suggested_at < $2::date) AS auto`,
      [`${previous}-01`, current],
    )
  ).rows[0];
  const toClassify = Number(counts?.to_classify ?? 0);
  const auto = Number(counts?.auto ?? 0);
  await createTask(
    db,
    {
      title: `Revue des finances de ${monthLabel(`${previous}-01`)}`,
      notes:
        `Finances › Revue, mois de ${monthLabel(`${previous}-01`)} : budget du mois, dépassements, abonnements, patrimoine. ` +
        `À classer : ${toClassify}. Classées seules par Claude : ${auto} (à vérifier, annulables).`,
      contextId: "perso",
      dueOn: addDays(today, 6),
      importance: 2,
      estimateMinutes: 20,
      source: "automation",
      externalId,
    },
    actor,
  );
  return externalId;
}

export async function createFiscalTasks(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const created: string[] = [];
  for (const reminder of fiscalRemindersDue(today)) {
    if (await exists(db, reminder.externalId)) continue;
    created.push(reminder.externalId);
    if (dryRun) continue;
    await createTask(
      db,
      {
        title: reminder.title,
        notes: reminder.notes,
        contextId: "perso",
        dueOn: reminder.dueOn,
        importance: 2,
        source: "automation",
        externalId: reminder.externalId,
      },
      actor,
    );
  }
  return created;
}
