import type { Actor } from "../lib/audit/audit";
import { withTransaction, type Queryable } from "../lib/db";
import { addDays } from "../lib/time";
import { createTask } from "../domains/tasks/tasks";
import { linkedAccounts, markConsentReminded } from "../domains/finances/consents";
import { monthLabel } from "../domains/finances/format";
import { fiscalRemindersDue } from "../domains/finances/fiscal";
import { reviewCounts } from "../domains/finances/overview";

/**
 * Règles des finances (lot 4), appelées par builtin.ts :
 * - « Consentements bancaires » : une tâche 14 jours avant la fin du
 *   consentement donné à la banque (date notée par Alex), et une quand Actual
 *   dit qu'un compte doit être relié à nouveau ;
 * - « Revue mensuelle des finances » : la tâche de 20 minutes du début de mois ;
 * - « Rappels fiscaux » : attestations, déclaration, épargne-pension.
 *
 * Chaque tâche a un identifiant stable (source « automation ») : jamais deux
 * fois la même, même si la règle tourne chaque jour. Les données viennent des
 * fonctions publiques du module Finances, jamais de ses tables.
 */
export const CONSENT_NOTICE_DAYS = 14;

async function exists(db: Queryable, externalId: string): Promise<boolean> {
  return Boolean((await db.query(`SELECT 1 FROM items WHERE source = 'automation' AND external_id = $1`, [externalId])).rowCount);
}

type ReminderTask = { externalId: string; title: string; notes: string; dueOn: string; importance: number; remindedFor?: string };

export async function createConsentTasks(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const created: string[] = [];
  for (const account of await linkedAccounts(db)) {
    const where = `${account.name}${account.budgetName ? ` (${account.budgetName})` : ""}`;
    const tasks: ReminderTask[] = [];
    const expiresOn = account.expiresOn;
    if (expiresOn && expiresOn <= addDays(today, CONSENT_NOTICE_DAYS) && account.remindedFor !== expiresOn) {
      tasks.push({
        externalId: `consentement:${account.connectorId}:${account.remoteId}:${expiresOn}`,
        title: `Renouveler l'accès bancaire : ${where}`,
        notes:
          `Le consentement donné à la banque ${expiresOn < today ? "a expiré" : "expire"} le ${expiresOn}. ` +
          "Dans Actual : ouvre le compte, puis « Reauthorize » (Enable Banking). " +
          "Note ensuite la nouvelle date dans Réglages › Finances (docs/runbooks/renouveler-un-consentement-bancaire.md).",
        // Deux jours avant la fin, ou aujourd'hui si c'est déjà plus tard.
        dueOn: [today, addDays(expiresOn, -2)].sort()[1]!,
        importance: expiresOn <= addDays(today, 3) ? 3 : 2,
        remindedFor: expiresOn,
      });
    }
    if (account.bankSyncStatus === "reauth-required") {
      tasks.push({
        externalId: `reconnexion:${account.connectorId}:${account.remoteId}:${today.slice(0, 7)}`,
        title: `Relier à nouveau le compte : ${where}`,
        notes:
          "Actual dit que la banque demande un nouveau consentement : plus aucune transaction n'arrive. " +
          "Dans Actual : ouvre le compte, puis « Reauthorize » (Enable Banking), et note la date dans Réglages › Finances.",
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
        if (task.remindedFor) await markConsentReminded(client, account.connectorId, account.remoteId, task.remindedFor);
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
  const current = `${today.slice(0, 7)}-01`;
  const previous = addDays(current, -1).slice(0, 7);
  const externalId = `revue-finances:${previous}`;
  if (await exists(db, externalId)) return null;
  const counts = await reviewCounts(db, `${previous}-01`, current);
  if (!counts.budgets) return null;
  if (dryRun) return externalId;
  const month = monthLabel(`${previous}-01`);
  await createTask(
    db,
    {
      title: `Revue des finances de ${month}`,
      notes:
        `Finances › Revue, mois de ${month} : budget du mois, dépassements, paiements réguliers, patrimoine. ` +
        `À classer : ${counts.toClassify}. Classées seules par Claude : ${counts.autoApplied} (à vérifier, annulables).`,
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
