import "server-only";
import type { ProjectCard } from "@/components/today/projects";
import { metricHistory } from "@/domains/business/business";
import { HISTORY_RANGES, sparkline, type HistoryRange } from "@/domains/business/format";
import { changeSince, comparableChange, projectActions } from "@/domains/business/project-card";
import { nextActionOf, projectPilotage, type ProjectPilotage } from "@/domains/business/projects";
import { listOccurrences, type OccurrenceView } from "@/domains/calendar/events";
import { listHubApps } from "@/domains/hub/hub";
import { listTasks, type Task } from "@/domains/tasks/tasks";
import { listContexts, type Context } from "@/lib/contexts/contexts";
import { listModules } from "@/lib/modules/settings";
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
 * Plan unique 29 : les chiffres se lisent avec leur historique (courbe et écart sur 7 jours, 1 mois,
 * 1 an), la carte résume ce qui a changé depuis la dernière ouverture du projet, et propose deux
 * actions selon le projet et les modules allumés.
 */

type History = ReadonlyMap<string, readonly { day: string; value: number }[]>;
const RANGES = Object.keys(HISTORY_RANGES) as HistoryRange[];

export type CardExtras = {
  pilotage?: ReadonlyMap<string, ProjectPilotage>;
  /** Historique des indicateurs (`connecteur:clé`), lu par `loadMetricHistory`. */
  history?: History;
  /** Les modules allumés : une action d'un module éteint n'est pas proposée. */
  modules?: ReadonlySet<string>;
};

type HubApp = Awaited<ReturnType<typeof listHubApps>>[number];

export function buildProjectCards(
  contexts: readonly Context[],
  hubApps: readonly HubApp[],
  openTasks: readonly Task[],
  weekEvents: readonly OccurrenceView[],
  today: string,
  now: Date,
  { pilotage = new Map(), history = new Map(), modules = new Set() }: CardExtras = {},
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
    const metrics = apps
      .flatMap((a) => a.metrics.map((m) => ({ ...m, points: history.get(`${a.connectorId}:${m.key}`) ?? [] })))
      .slice(0, 3);
    const seen = p?.sinceVisit ?? null;
    const seenDay = seen ? localDate(seen.seenAt) : null;
    return {
      id: c.id,
      label: c.label,
      color: c.color,
      bubbles: projectBubbles(c.id, [...openTasks], events, today, now, sunday),
      subtitle: apps.length ? apps.map((a) => a.label).join(" · ") : "Sans application branchée",
      metrics: metrics.map((m) => ({
        label: m.label,
        value: m.value,
        unit: m.unit,
        trend: m.trend,
        since: m.points[0]?.day ?? null,
        ranges: Object.fromEntries(
          RANGES.map((r) => {
            const from = addDays(today, -HISTORY_RANGES[r]);
            const change = comparableChange(m.points, today, r);
            return [
              r,
              {
                change: change && { delta: change.delta, percent: change.percent },
                points: sparkline(m.points.filter((x) => x.day >= from && x.day <= today).map((x) => x.value)),
              },
            ];
          }),
        ) as ProjectCard["metrics"][number]["ranges"],
      })),
      sinceVisit:
        seen && seenDay
          ? {
              seenAt: seen.seenAt.toISOString(),
              mails: seen.mails,
              newTasks: seen.newTasks,
              doneTasks: seen.doneTasks,
              metrics: metrics.flatMap((m) => {
                const delta = changeSince(m.points, seenDay);
                return delta ? [{ label: m.label, delta, unit: m.unit }] : [];
              }),
            }
          : null,
      actions: projectActions(
        c.id,
        apps.map((a) => ({ appId: a.appId, open: a.openTasks + a.openRequests })),
        modules,
      ),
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

/** L'historique (un an) des indicateurs des applications branchées à un projet : une requête. */
export function loadMetricHistory(pool: Queryable, hubApps: readonly HubApp[], today: string) {
  return metricHistory(
    pool,
    hubApps.filter((a) => a.enabled && a.contextId).map((a) => a.connectorId),
    addDays(today, -HISTORY_RANGES["1a"] - 40),
  );
}

/** Pour une page qui n'a rien lu d'autre (la page Projets). */
export async function loadProjectCards(pool: Queryable, today: string, now: Date): Promise<ProjectCard[]> {
  const monday = startOfWeek(today);
  const [contexts, hubApps, openTasks, weekEvents, modules] = await Promise.all([
    listContexts(pool),
    listHubApps(pool),
    listTasks(pool, { view: "contextes", today, limit: 500 }),
    listOccurrences(pool, startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))),
    listModules(pool),
  ]);
  const [pilotage, history] = await Promise.all([loadPilotage(pool, contexts, now), loadMetricHistory(pool, hubApps, today)]);
  return buildProjectCards(contexts, hubApps, openTasks, weekEvents, today, now, {
    pilotage,
    history,
    modules: new Set(modules.filter((m) => m.enabled).map((m) => m.id)),
  });
}
