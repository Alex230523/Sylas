import "server-only";
import { listOccurrences } from "@/domains/calendar/events";
import {
  allowanceTotals,
  listAllowanceCaps,
  listAllowances,
  listFunding,
  listPayouts,
  metricHistory,
  type Funding,
  type PayoutRow,
} from "@/domains/business/business";
import {
  ALLOWANCE_KINDS,
  HISTORY_RANGES,
  allowanceProgress,
  metricChange,
  payoutsOfYear,
  sparkline,
  type AllowanceCap,
  type AllowanceKind,
  type AllowanceProgress,
  type HistoryRange,
  type YearPayouts,
} from "@/domains/business/format";
import { listHubApps, listHubEntries } from "@/domains/hub/hub";
import { listPeople } from "@/domains/crm/people";
import { listTasks } from "@/domains/tasks/tasks";
import { listNotes } from "@/domains/notes/notes";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext, personalSpaceHref } from "@/lib/contexts/projects";
import { listModules } from "@/lib/modules/settings";
import { addDays, localDate } from "@/lib/time";
import { getProjectSettings, type ProjectStatus } from "@/domains/business/projects";
import { getPool } from "./runtime";

/**
 * Ce qu'une fenêtre de projet montre (lot 14B), lu une fois pour la page
 * `/projets/[id]` et pour la fenêtre ouverte depuis Aujourd'hui. Tout est
 * réel : un bloc sans données le dit, rien n'est inventé.
 */

/**
 * Les blocs propres à certains projets : les défraiements d'Alex et les
 * financements du club pour Tigerstorm, les versements de la société pour
 * Prêt. Un autre contexte qui reçoit de telles lignes les montre aussi.
 */
const FEATURES: Record<string, { allowances?: boolean; funding?: boolean; payouts?: boolean }> = {
  tigerstorm: { allowances: true, funding: true },
  pret: { payouts: true },
};

export type TodoRow = {
  key: string;
  title: string;
  dueOn: string | null;
  dueTime: string | null;
  source: string;
  href: string;
  late: boolean;
};
export type KpiView = {
  key: string;
  label: string;
  value: number;
  unit: string | null;
  app: string;
  since: string | null;
  /** L'évolution sur chaque période : la fenêtre passe de l'une à l'autre sans rien relire. */
  ranges: Record<HistoryRange, { percent: number | null; points: string }>;
};

export type ProjectWindowData = {
  context: { id: string; label: string; color: string | null };
  /** Plan unique 28 : statut et étoile du projet (sans ligne : actif, pas favori). */
  settings: { status: ProjectStatus; favorite: boolean };
  today: string;
  range: HistoryRange;
  todo: TodoRow[];
  nextEvent: { title: string; start: string; href: string } | null;
  appsConnected: number;
  kpis: KpiView[];
  allowances: {
    progress: AllowanceProgress[];
    missingCaps: AllowanceKind[];
    caps: AllowanceCap[];
    years: { kind: AllowanceKind; year: number; totalEur: number }[];
    recent: { id: string; kind: AllowanceKind; day: string; amountEur: number; note: string | null }[];
  } | null;
  funding: Funding[] | null;
  /** Les fiches du CRM qu'un sponsor ou un subside peut désigner comme contact. */
  contacts: { id: string; name: string }[];
  payouts: { rows: PayoutRow[]; year: YearPayouts; previous: { year: number; grossEur: number }[] } | null;
  /** Les notes rangées dans ce projet (17 décembre), les plus récentes d'abord ; null si le module Notes est éteint. */
  notes: { id: string; title: string; excerpt: string | null; pinned: boolean; updatedAt: string }[] | null;
  notesTotal: number;
};

export function parseRange(value: string | undefined): HistoryRange {
  return value && value in HISTORY_RANGES ? (value as HistoryRange) : "1m";
}

/**
 * Un ancien lien /projets/<id> d'une casquette qui n'est pas un projet :
 * l'adresse de l'espace qui gère ses données (agenda, Maison, Voyages…), sinon
 * null (projet, ou casquette inconnue).
 */
export async function personalContextRedirect(contextId: string): Promise<string | null> {
  const context = (await listContexts(getPool(), { includeArchived: true })).find((c) => c.id === contextId);
  return context && !isProjectContext(context) ? personalSpaceHref(context) : null;
}

export async function loadProjectWindow(contextId: string, range: HistoryRange): Promise<ProjectWindowData | null> {
  const pool = getPool();
  const contexts = await listContexts(pool);
  const context = contexts.find((c) => c.id === contextId);
  // Une catégorie (Couple, Famille, Amis, Foyer, Vacances…) n'a pas de fenêtre de projet : la page redirige avant d'arriver ici.
  if (!context || !isProjectContext(context)) return null;
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const modules = await listModules(pool);
  const hubOn = modules.find((m) => m.id === "mega-hub")?.enabled ?? false;
  const tasksOn = modules.find((m) => m.id === "taches")?.enabled ?? false;
  const crmOn = modules.find((m) => m.id === "crm")?.enabled ?? false;
  const notesOn = modules.find((m) => m.id === "notes")?.enabled ?? false;
  const features = FEATURES[contextId] ?? {};

  const [tasks, apps, upcoming, funding, payouts, allowances, notes, settings] = await Promise.all([
    tasksOn ? listTasks(pool, { view: "contextes", contextId, today, limit: 200 }) : [],
    hubOn ? listHubApps(pool) : [],
    listOccurrences(pool, new Date(), new Date(Date.now() + 60 * 86_400_000)),
    listFunding(pool, contextId),
    listPayouts(pool, contextId),
    features.allowances ? listAllowances(pool, { from: `${year - 3}-01-01` }) : Promise.resolve([]),
    notesOn ? listNotes(pool, { contextId, limit: 200 }) : Promise.resolve(null),
    getProjectSettings(pool, contextId),
  ]);
  const myApps = apps.filter((a) => a.contextId === contextId && a.enabled);
  const [hubEntries, history] = await Promise.all([
    Promise.all(myApps.map((a) => listHubEntries(pool, { app: a.appId, limit: 20 }, today))).then((lists) => lists.flat()),
    metricHistory(
      pool,
      myApps.map((a) => a.connectorId),
      addDays(today, -HISTORY_RANGES["1a"]),
    ),
  ]);

  const todo: TodoRow[] = [
    ...tasks.map((t) => {
      const day = t.dueOn ?? t.plannedOn;
      return {
        key: t.id,
        title: t.title,
        dueOn: day,
        dueTime: t.dueTime,
        source: "Tâche",
        href: `/taches/${t.id}`,
        late: Boolean(day && day < today),
      };
    }),
    ...hubEntries.map((e) => ({
      key: e.itemId,
      title: e.title,
      dueOn: e.dueOn,
      dueTime: null,
      source: e.appLabel,
      href: `/elements/${e.itemId}`,
      late: Boolean(e.dueOn && e.dueOn < today),
    })),
  ]
    .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"))
    .slice(0, 12);

  const next = upcoming.find((o) => o.contextId === contextId && o.status !== "cancelled");

  const kpis: KpiView[] = myApps.flatMap((a) =>
    a.metrics.map((m) => {
      const points = history.get(`${a.connectorId}:${m.key}`) ?? [];
      const ranges = Object.fromEntries(
        (Object.keys(HISTORY_RANGES) as HistoryRange[]).map((r) => {
          const from = addDays(today, -HISTORY_RANGES[r]);
          return [
            r,
            {
              percent: metricChange(points, today, r)?.percent ?? null,
              points: sparkline(points.filter((p) => p.day >= from).map((p) => p.value)),
            },
          ];
        }),
      ) as KpiView["ranges"];
      return {
        key: `${a.connectorId}:${m.key}`,
        label: m.label,
        value: m.value,
        unit: m.unit,
        app: a.label,
        since: points[0]?.day ?? null,
        ranges,
      };
    }),
  );

  let allowanceBlock: ProjectWindowData["allowances"] = null;
  if (features.allowances || allowances.length) {
    const [caps, totals] = await Promise.all([listAllowanceCaps(pool), allowanceTotals(pool)]);
    const thisYear = caps.filter((c) => c.year === year);
    allowanceBlock = {
      // Le volontariat ordinaire n'apparaît que s'il sert : Alex est défrayé comme coach.
      progress: [...thisYear]
        .sort((a, b) => ALLOWANCE_KINDS.indexOf(a.kind) - ALLOWANCE_KINDS.indexOf(b.kind))
        .filter((c) => c.kind !== "volunteer" || allowances.some((a) => a.kind === "volunteer"))
        .map((c) =>
          allowanceProgress(
            c,
            allowances.filter((a) => a.kind === c.kind).map((a) => ({ day: a.day, amountEur: a.amountEur })),
            today,
          ),
        ),
      missingCaps: ALLOWANCE_KINDS.filter((k) => k !== "volunteer" && !thisYear.some((c) => c.kind === k)),
      caps,
      years: totals.filter((t) => t.year >= year - 2).map((t) => ({ kind: t.kind, year: t.year, totalEur: t.totalEur })),
      recent: allowances.slice(0, 8).map((a) => ({ id: a.id, kind: a.kind, day: a.day, amountEur: a.amountEur, note: a.note })),
    };
  }

  let payoutBlock: ProjectWindowData["payouts"] = null;
  if (features.payouts || payouts.length) {
    const years = [...new Set(payouts.map((p) => Number(p.paidOn.slice(0, 4))))].filter((y) => y < year).sort((a, b) => b - a);
    payoutBlock = {
      rows: payouts,
      year: payoutsOfYear(payouts, year),
      previous: years.slice(0, 3).map((y) => ({ year: y, grossEur: payoutsOfYear(payouts, y).grossEur })),
    };
  }

  return {
    context: { id: context.id, label: context.label, color: context.color },
    settings,
    today,
    range,
    todo,
    nextEvent: next
      ? {
          title: next.title,
          start: next.start.toISOString(),
          href: next.recurring
            ? `/agenda/evenements/${next.eventId}?occurrence=${next.start.toISOString()}`
            : `/agenda/evenements/${next.eventId}`,
        }
      : null,
    appsConnected: myApps.length,
    kpis,
    allowances: allowanceBlock,
    funding: features.funding || funding.length ? funding : null,
    contacts:
      crmOn && (features.funding || funding.length)
        ? (await listPeople(pool, {})).slice(0, 500).map((p) => ({ id: p.id, name: p.displayName }))
        : [],
    payouts: payoutBlock,
    notes: notes
      ? notes
          .slice(0, 6)
          .map((n) => ({ id: n.id, title: n.title, excerpt: n.excerpt, pinned: n.pinned, updatedAt: n.updatedAt.toISOString() }))
      : null,
    notesTotal: notes?.length ?? 0,
  };
}
