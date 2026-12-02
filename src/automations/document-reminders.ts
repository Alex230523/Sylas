import type { Actor } from "../lib/audit/audit";
import { withTransaction, type Queryable } from "../lib/db";
import { linkItems } from "../lib/items/links";
import { documentsToRenew, isUrgentRenewal, renewalDueOn } from "../domains/documents/documents";
import { purgeOldImports } from "../domains/documents/imports";
import { createTask } from "../domains/tasks/tasks";

/**
 * Règle « Documents qui expirent » (lot 3) : quand le délai de rappel d'un
 * document arrive (30 jours avant par défaut, réglable par document), une
 * tâche « Renouveler » avec la date d'expiration comme échéance — une seule
 * par date d'expiration (identifiant stable) : renouveler le document et
 * changer sa date en fera naître une nouvelle le moment venu.
 *
 * Un document de santé ne donne jamais son titre à la tâche.
 */
export async function createRenewalTasks(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const created: string[] = [];
  for (const document of await documentsToRenew(db, today)) {
    const externalId = `expiration:${document.id}:${document.expiresOn}`;
    const exists = await db.query(`SELECT 1 FROM items WHERE source = 'automation' AND external_id = $1`, [externalId]);
    if (exists.rowCount) continue;
    created.push(document.id);
    if (dryRun) continue;
    await withTransaction(db, async (client) => {
      const task = await createTask(
        client,
        {
          title:
            document.category === "sante"
              ? "Renouveler un document médical (voir Documents)"
              : `Renouveler : ${document.title}`.slice(0, 500),
          notes: document.expiresOn < today ? `Expiré depuis le ${document.expiresOn}.` : `Expire le ${document.expiresOn}.`,
          dueOn: renewalDueOn(document.expiresOn, today),
          importance: isUrgentRenewal(document.expiresOn, today) ? 3 : 2,
          source: "automation",
          externalId,
        },
        actor,
      );
      await linkItems(client, { fromItemId: task.id, toItemId: document.id, relation: "created_from" }, actor);
    });
  }
  return created;
}

/** Ménage de la file d'import, une fois par jour avec la règle. */
export async function tidyDocumentImports(db: Queryable, dryRun: boolean): Promise<number> {
  return dryRun ? 0 : purgeOldImports(db);
}
