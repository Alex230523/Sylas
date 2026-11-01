import type { Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { listStartingOccurrences } from "../domains/calendar/events";
import { applyTemplates, listTemplates } from "../domains/tasks/templates";

/**
 * Automatisation du lot 1 « Événement → préparation et suivi »
 * (docs/cahier-des-charges/agenda.md).
 *
 * Toutes les 10 minutes (et après chaque synchronisation d'agenda), le
 * worker présente aux modèles de tâches les occurrences qui commencent dans
 * les 14 prochains jours. Un modèle ne s'applique qu'une fois par occurrence
 * (table task_template_applications) : relancer ne crée jamais de doublon.
 *
 * C'est une automatisation (et non une fonction d'un module) parce qu'elle
 * relie DEUX modules : elle lit l'agenda par sa fonction publique et crée
 * les tâches par celle du module Tâches, sans toucher leurs tables.
 * Elle n'agit que dans SYLAS : aucune écriture vers l'extérieur.
 */
export const PREPARATION_HORIZON_DAYS = 14;
export const PREPARATION_ACTOR: Actor = "automation:preparation-evenements";

export async function prepareUpcomingEvents(db: Queryable, now = new Date(), horizonDays = PREPARATION_HORIZON_DAYS): Promise<number> {
  const templates = (await listTemplates(db)).filter((t) => t.enabled);
  if (!templates.length) return 0;
  const until = new Date(now.getTime() + horizonDays * 86_400_000);
  let created = 0;
  for (const occurrence of await listStartingOccurrences(db, now, until)) {
    created += await applyTemplates(db, occurrence, PREPARATION_ACTOR, templates);
  }
  return created;
}
