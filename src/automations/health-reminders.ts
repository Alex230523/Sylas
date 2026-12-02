import type { Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../lib/db";
import { linkItems } from "../lib/items/links";
import { isModuleEnabled } from "../lib/modules/settings";
import { notificationExists, notify } from "../lib/notifications/notifications";
import { addDays, localDate } from "../lib/time";
import { formatSlot } from "../domains/health/format";
import { daySchedule } from "../domains/health/intakes";
import { vaccinesDueBefore } from "../domains/health/records";
import { addShoppingForTreatment } from "../domains/health/shopping";
import { getTreatment, markLowStockHandled, untreatedLowStock } from "../domains/health/treatments";
import { createTask } from "../domains/tasks/tasks";

/**
 * Automatisations du lot 3 autour de la santé (docs/cahier-des-charges/sante.md).
 *
 * - Rappels de prise : à l'heure d'un créneau, une notification SANS NOM
 *   (« Prises de 8 h : 2 à prendre ») — une notification s'affiche sur un
 *   écran verrouillé. Un créneau de plus de 3 heures n'est plus rappelé.
 * - Stock bas : une tâche « Racheter » (le nom seulement pour un complément
 *   non discret), et la ligne sur la liste de courses pour ce complément.
 * - Rappels de vaccin : une tâche 30 jours avant la date prévue, sans le nom.
 *
 * Ces règles relient Santé, Tâches et Courses par leurs fonctions publiques.
 * Le nom d'un traitement ne quitte la zone santé que pour un complément
 * qu'Alex n'a pas marqué « discret ».
 */
const LATE_LIMIT_MS = 3 * 3600_000;
export const VACCINE_NOTICE_DAYS = 30;

/** Créneaux passés et pas encore confirmés : une notification chacun, une seule fois. */
export async function notifyDueSlots(db: Queryable, now: Date, actor: Actor, dryRun: boolean): Promise<string[]> {
  const today = localDate(now);
  const due = (await daySchedule(db, today)).filter(
    (s) => s.pending > 0 && s.at.getTime() <= now.getTime() && now.getTime() - s.at.getTime() <= LATE_LIMIT_MS,
  );
  const notified: string[] = [];
  for (const slot of due) {
    const key = `prise:${today}T${slot.time}`;
    if (await notificationExists(db, key)) continue;
    notified.push(slot.time);
    if (dryRun) continue;
    await notify(db, {
      level: "info",
      title: `Prises de ${formatSlot(slot.time)} : ${slot.pending} à prendre`,
      body: "Ouvre SYLAS pour confirmer d'un geste.",
      href: "/sante/prises",
      source: actor,
      dedupeKey: key,
      push: true,
    });
  }
  return notified;
}

/**
 * Stock sous le seuil : une tâche « Racheter » et, pour un complément non
 * discret, une ligne de courses — une seule fois par épisode de stock bas
 * (le marqueur se lève quand le stock repasse au-dessus du seuil). Cocher la
 * tâche sans mettre le stock à jour ne la fait donc pas revenir.
 */
export async function handleLowStock(db: Queryable, keyring: Keyring, actor: Actor, dryRun: boolean): Promise<string[]> {
  const pending = await untreatedLowStock(db);
  if (dryRun || !pending.length) return pending;
  const tasksOn = await isModuleEnabled(db, "taches");
  for (const id of pending) {
    const treatment = await getTreatment(db, keyring, id);
    if (!treatment) continue;
    const label = treatment.discreet ? null : treatment.name;
    await withTransaction(db, async (client) => {
      if (tasksOn) {
        const task = await createTask(
          client,
          {
            title: label ? `Racheter : ${label}` : "Racheter un traitement (voir Santé)",
            notes: "Stock sous le seuil choisi dans Santé.",
            contextId: "sante",
            importance: treatment.daysLeft !== null && treatment.daysLeft <= 3 ? 3 : 2,
            dueOn: localDate(),
          },
          actor,
        );
        await linkItems(client, { fromItemId: task.id, toItemId: treatment.id, relation: "created_from" }, actor);
      }
      if (label) await addShoppingForTreatment(client, treatment.id, label, actor);
      await markLowStockHandled(client, treatment.id);
    });
  }
  return pending;
}

/** Rappels de vaccin dans les 30 jours : une tâche par rappel, sans le nom du vaccin. */
export async function createVaccineTasks(db: Queryable, today: string, actor: Actor, dryRun: boolean): Promise<string[]> {
  const created: string[] = [];
  for (const vaccine of await vaccinesDueBefore(db, addDays(today, VACCINE_NOTICE_DAYS))) {
    const externalId = `vaccin:${vaccine.id}:${vaccine.nextDueOn}`;
    const exists = await db.query(`SELECT 1 FROM items WHERE source = 'automation' AND external_id = $1`, [externalId]);
    if (exists.rowCount) continue;
    created.push(vaccine.id);
    if (dryRun) continue;
    await withTransaction(db, async (client) => {
      const task = await createTask(
        client,
        {
          title: "Rappel de vaccin à prévoir (voir Santé)",
          contextId: "sante",
          dueOn: vaccine.nextDueOn < today ? today : vaccine.nextDueOn,
          importance: 2,
          source: "automation",
          externalId,
        },
        actor,
      );
      await linkItems(client, { fromItemId: task.id, toItemId: vaccine.id, relation: "created_from" }, actor);
    });
  }
  return created;
}
