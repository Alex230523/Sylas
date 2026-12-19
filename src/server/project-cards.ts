import "server-only";
import type { ProjectCard } from "@/components/today/projects";
import { nextActionOf, projectPilotage, type ProjectPilotage } from "@/domains/business/projects";
import { listOccurrences, type OccurrenceView } from "@/domains/calendar/events";
import { listHubApps } from "@/domains/hub/hub";
import { listTasks, type Task } from "@/domains/tasks/tasks";
import { listContexts, type Context } from "@/lib/contexts/contexts";
import { projectContexts } from "@/lib/contexts/projects";
import type { Queryable } from "@/lib/db";
import { addDays, localDate, startOfLocalDay, startOfWeek } from "@/lib/time";
import { projectBubbles } from "@/lib/today";

/**
 * Les cartes « Projets » : une par casquette professionnelle, avec ses bulles
 * (aujourd'hui, plus tard, rendez-vous de la semaine) et les chiffres de
 * l'application branchée. La page Aujourd'hui en montre l'aperçu, la page
 * Projets (/hub) la version complète : une seule façon de les calculer.
 * Plan unique 28 : en plus, le pilotage (statut, étoile, prochaine action et
 * rendez-vous, qui on attend, mails, documents et contacts) ; le nombre de
 * requêtes ne dépend pas du nombre de projets.
 */

type HubApp = Awaited<ReturnType<typeof listHubApps>>[number];

export function buildProjectCards(
  contexts: readonly Context[],
  hubApps: readonly HubApp[],
  openTasks: readonly Task[],
  weekEvents: readonly OccurrenceView[],
  today: string,
  now: Date,
  pilotage: ReadonlyMap<string, ProjectPilotage> = new Map(),
): ProjectCard[] {
  const sunday = addDays(startOfWeek(today), 6);
  const events = weekEvents.map((o) => ({ contextId: o.contextId, start: o.start, cancelled: o.status === "cancelled" }));
  // La règle est celle de src/lib/contexts/projects.ts : les cinq catégories du calendrier, Perso, Santé, Sport et le Homestead n'ont pas de carte.
  return projectContexts(contexts).map((c) => {
    const apps = hubApps.filter((a) => a.contextId === c.id && a.enabled);
    const p = pilotage.get(c.id);
    const action = nextActionOf(openTasks, c.id);
    const waiting = p?.waiting ?? null;
    const eventDay = p?.nextEvent ? localDate(p.nextEvent.start) : null;
    const deadlines = [action?.dueOn, eventDay].filter((d): d is string => Boolean(d)).sort();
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
      status: p?.status ?? "active",
      favorite: p?.favorite ?? false,
      nextAction: action ? { title: action.title, dueOn: action.dueOn, href: `/taches/${action.taskId}` } : null,
      nextEvent: p?.nextEvent
        ? { title: p.nextEvent.title, start: p.nextEvent.start.toISOString(), href: `/agenda/evenements/${p.nextEvent.eventId}` }
        : null,
      waiting: waiting ? { who: waiting.who, title: waiting.title, others: waiting.others, href: `/taches/${waiting.taskId}` } : null,
      counts: p?.counts ?? { mails: 0, documents: 0, contacts: 0 },
      lastActivity: p?.lastActivity?.toISOString() ?? null,
      nextDeadline: deadlines[0] ?? null,
      sources: apps.map((a) => ({ label: a.label, status: a.status, lastSuccessAt: a.lastSuccessAt?.toISOString() ?? null })),
    };
  });
}

/** Le pilotage des casquettes qui sont des projets (quatre requêtes, quel que soit leur nombre). */
export function loadPilotage(pool: Queryable, contexts: readonly Context[], now: Date) {
  return projectPilotage(
    pool,
    projectContexts(contexts).map((c) => c.id),
    now,
  );
}

/** Pour une page qui n'a rien lu d'autre (la page Projets). */
export async function loadProjectCards(pool: Queryable, today: string, now: Date): Promise<ProjectCard[]> {
  const monday = startOfWeek(today);
  const [contexts, hubApps, openTasks, weekEvents] = await Promise.all([
    listContexts(pool),
    listHubApps(pool),
    listTasks(pool, { view: "contextes", today, limit: 500 }),
    listOccurrences(pool, startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))),
  ]);
  const pilotage = await loadPilotage(pool, contexts, now);
  return buildProjectCards(contexts, hubApps, openTasks, weekEvents, today, now, pilotage);
}
