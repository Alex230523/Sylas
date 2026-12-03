import type { Pool } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { emitEvent } from "../lib/events/events";
import { linkItems } from "../lib/items/links";
import { notify } from "../lib/notifications/notifications";
import { withTransaction } from "../lib/db";
import { addDays } from "../lib/time";
import { WARRANTY_NOTICE_DAYS } from "../domains/inventory/format";
import { markOverdueNotified, overdueLoans } from "../domains/inventory/loans";
import { markWarrantyNotified, warrantiesToRemind } from "../domains/inventory/objects";
import { createTask } from "../domains/tasks/tasks";

/**
 * Automatisations du lot 8 « Inventaire » (catalogue : catalog.ts ; câblage :
 * builtin.ts ; ADR 0034). Rien ne part chez Claude.
 *
 * - « Fin de garantie » : une garantie qui finit dans moins de 30 jours donne
 *   une tâche « Vérifier … avant la fin de garantie » (échéance une semaine
 *   avant), une seule fois par date de fin ;
 * - « Prêts en retard » : un prêt dont la date de retour est passée donne une
 *   notification, une seule fois par date de retour (la tâche de rappel, elle,
 *   existe depuis le prêt).
 */
export async function warrantyReminders(pool: Pool, actor: Actor, today: string, dryRun: boolean) {
  const objects = await warrantiesToRemind(pool, today, WARRANTY_NOTICE_DAYS);
  if (dryRun) return { objects: objects.map((o) => o.name), created: [] as string[] };
  const created: string[] = [];
  for (const object of objects) {
    const taskId = await withTransaction(pool, async (client) => {
      if (!(await markWarrantyNotified(client, object.id, object.warrantyUntil!))) return null;
      const due = addDays(object.warrantyUntil!, -7) < today ? today : addDays(object.warrantyUntil!, -7);
      const task = await createTask(
        client,
        {
          title: `Vérifier « ${object.name.slice(0, 150)} » avant la fin de garantie`.slice(0, 300),
          dueOn: due,
          notes: `La garantie finit le ${object.warrantyUntil}. Un défaut à signaler, c'est maintenant.`,
        },
        actor,
      );
      await linkItems(client, { fromItemId: task.id, toItemId: object.id, relation: "involves" }, actor);
      await emitEvent(client, { type: "inventory.warranty_reminded", actor, itemId: object.id, payload: {} });
      return task.id;
    });
    if (taskId) created.push(taskId);
  }
  return { objects: objects.map((o) => o.name), created };
}

export async function overdueLoanReminders(pool: Pool, actor: Actor, today: string, dryRun: boolean) {
  const loans = await overdueLoans(pool, today);
  if (dryRun) return { loans: loans.map((l) => `${l.itemTitle} (${l.personName})`), notified: [] as string[] };
  const notified: string[] = [];
  for (const loan of loans) {
    const done = await withTransaction(pool, async (client) => {
      if (!(await markOverdueNotified(client, loan.id, loan.dueOn!))) return false;
      await notify(client, {
        level: "warning",
        title: loan.direction === "out" ? "Un prêt aurait dû revenir" : "Un emprunt est à rendre",
        // Le titre et le nom restent dans SYLAS : la notification de l'iPhone peut s'afficher sur l'écran verrouillé.
        body:
          loan.direction === "out"
            ? "La date de retour est passée : voir Inventaire › Prêts."
            : "La date est passée : voir Inventaire › Prêts.",
        source: actor,
        href: "/inventaire/prets",
        itemId: loan.itemId,
      });
      await emitEvent(client, { type: "inventory.loan_overdue", actor, itemId: loan.itemId, payload: { direction: loan.direction } });
      return true;
    });
    if (done) notified.push(loan.itemId);
  }
  return { loans: loans.map((l) => `${l.itemTitle} (${l.personName})`), notified };
}
