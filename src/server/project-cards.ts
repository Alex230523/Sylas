import "server-only";
import type { ProjectCard } from "@/components/today/projects";
import { listOccurrences, type OccurrenceView } from "@/domains/calendar/events";
import { listHubApps } from "@/domains/hub/hub";
import { listTasks, type Task } from "@/domains/tasks/tasks";
import { listContexts, type Context } from "@/lib/contexts/contexts";
import { addDays, startOfLocalDay, startOfWeek } from "@/lib/time";
import { projectBubbles } from "@/lib/today";

/**
 * Les cartes « Projets » : une par casquette professionnelle, avec ses bulles
 * (aujourd'hui, plus tard, rendez-vous de la semaine) et les chiffres de
 * l'application branchée. La page Aujourd'hui en montre l'aperçu, la page
 * Projets (/hub) la version complète : une seule façon de les calculer.
 */

// Perso, Santé et Sport ne sont pas des projets ; le Homestead a ses rappels dans « À savoir ».
export const NOT_PROJECTS = new Set(["perso", "sante", "sport", "homestead"]);

type HubApp = Awaited<ReturnType<typeof listHubApps>>[number];

export function buildProjectCards(
  contexts: readonly Context[],
  hubApps: readonly HubApp[],
  openTasks: readonly Task[],
  weekEvents: readonly OccurrenceView[],
  today: string,
  now: Date,
): ProjectCard[] {
  const sunday = addDays(startOfWeek(today), 6);
  const events = weekEvents.map((o) => ({ contextId: o.contextId, start: o.start, cancelled: o.status === "cancelled" }));
  return contexts
    .filter((c) => !NOT_PROJECTS.has(c.id))
    .map((c) => {
      const apps = hubApps.filter((a) => a.contextId === c.id && a.enabled);
      return {
        id: c.id,
        label: c.label,
        color: c.color,
        bubbles: projectBubbles(c.id, [...openTasks], events, today, now, sunday),
        metrics: apps
          .flatMap((a) => a.metrics.slice(0, 3).map((m) => ({ label: m.label, value: m.value, unit: m.unit, trend: m.trend })))
          .slice(0, 3),
        hubOpen: apps.reduce((n, a) => n + a.openTasks + a.openRequests, 0),
        connected: apps.length > 0,
      };
    });
}

/** Pour une page qui n'a rien lu d'autre (la page Projets). */
export async function loadProjectCards(pool: Parameters<typeof listContexts>[0], today: string, now: Date): Promise<ProjectCard[]> {
  const monday = startOfWeek(today);
  const [contexts, hubApps, openTasks, weekEvents] = await Promise.all([
    listContexts(pool),
    listHubApps(pool),
    listTasks(pool, { view: "contextes", today, limit: 500 }),
    listOccurrences(pool, startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))),
  ]);
  return buildProjectCards(contexts, hubApps, openTasks, weekEvents, today, now);
}
