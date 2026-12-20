import "server-only";
import type { HubApp } from "@/domains/hub/hub";
import { sparkline } from "@/domains/business/format";
import {
  APP_METRIC_KEYS,
  domainOf,
  quarterOf,
  supportStats,
  yearToDateChange,
  type QuarterBar,
  type SupportRequest,
} from "@/domains/business/app-activity-rules";
import type { CompanyRevenue, RepoSummary } from "@/domains/business/app-activity";
import type { KpiView } from "./project-window";

/**
 * Plan unique 33 : l'activité d'un projet qui est une application vendue (Prêt) — en-tête (domaine,
 * lecture du hub, dernière version), quatre métriques, revenus de la société par trimestre,
 * propriétaires de lieux, demandes d'aide et dépôt GitHub. Tout vient d'une source nommée ; ce qui
 * n'arrive pas reste vide et le dit.
 */

export type ActivityMetric = {
  key: string;
  label: string;
  value: number | null;
  unit: string | null;
  /** D'où vient le chiffre, dit à l'écran. */
  source: string;
  /** Ce qui manque quand `value` est null. */
  missing: string | null;
  /** Indicateur de l'application : son évolution sur la période choisie (7 jours, 1 mois, 1 an). */
  ranges: KpiView["ranges"] | null;
  since: string | null;
  /** Revenus : comparés à la même période de l'année d'avant, indépendamment de la période choisie. */
  year: { label: string; change: number | null; previousLabel: string; points: string } | null;
};

export type ProjectActivity = {
  domain: string | null;
  /** L'application branchée au méga hub et l'état de sa dernière lecture ; null si aucune n'est branchée. */
  hub: { app: string; state: HubApp["status"]; lastSuccessAt: string | null } | null;
  metrics: ActivityMetric[];
  revenue: { linked: boolean; year: number; currentQuarter: 1 | 2 | 3 | 4; bars: QuarterBar[]; yearToDateEur: number };
  owners: { key: string; label: string; value: number | null; unit: string | null }[];
  support: {
    connected: boolean;
    open: number;
    oldestOpenHours: number | null;
    medianCloseHours: number | null;
    list: { itemId: string; title: string; priority: SupportRequest["priority"]; origin: SupportRequest["origin"]; receivedAt: string }[];
  };
  repo: {
    name: string | null;
    /** Le dépôt suivi a-t-il été lu par le connecteur GitHub ? */
    read: boolean;
    openPulls: number;
    failures: number;
    lastRelease: { title: string; url: string; at: string } | null;
    lastCommit: { title: string; url: string; at: string } | null;
  };
};

const iso = (d: Date) => d.toISOString();

export function buildActivity(input: {
  today: string;
  appUrl: string | null;
  apps: readonly HubApp[];
  kpis: readonly KpiView[];
  revenue: CompanyRevenue;
  requests: readonly SupportRequest[];
  repoName: string | null;
  repo: RepoSummary | null;
  now: Date;
}): ProjectActivity {
  const { today, apps, kpis, revenue } = input;
  const app = apps[0] ?? null;
  const appLabel = app?.label ?? "l'application";
  const kpiOf = (key: string) => kpis.find((k) => k.key.endsWith(`:${key}`)) ?? null;
  const appMetric = (key: string, label: string): ActivityMetric => {
    const k = kpiOf(key);
    return {
      key,
      label: k?.label ?? label,
      value: k?.value ?? null,
      unit: k?.unit ?? null,
      source: `selon ${appLabel}`,
      missing: k ? null : app ? `${appLabel} n'envoie pas encore « ${key} »` : "application pas branchée au méga hub",
      ranges: k?.ranges ?? null,
      since: k?.since ?? null,
      year: null,
    };
  };
  const quarter = quarterOf(today);
  let cumulative = 0;
  const cumulativePoints = [0, ...revenue.quarters.slice(0, quarter).map((b) => (cumulative += b.total))];
  const metrics: ActivityMetric[] = [
    appMetric(APP_METRIC_KEYS.units, "Unités clientes"),
    appMetric(APP_METRIC_KEYS.owners, "Propriétaires inscrits"),
    {
      key: "revenue.year",
      label: `Revenus ${revenue.year} (société)`,
      value: revenue.budgets.length ? revenue.yearToDateEur : null,
      unit: "€",
      source: "selon Finances",
      missing: revenue.budgets.length ? null : "aucun budget d'Actual rangé sous ce projet",
      ranges: null,
      since: null,
      year: revenue.budgets.length
        ? {
            label: `du 1er janvier à aujourd'hui`,
            change: yearToDateChange(revenue.yearToDateEur, revenue.previousSamePeriodEur),
            previousLabel: `même période de ${revenue.year - 1}`,
            points: sparkline(cumulativePoints),
          }
        : null,
    },
    appMetric(APP_METRIC_KEYS.bookings, "Réservations de lieux"),
  ];
  const owner = (key: string, label: string) => {
    const k = kpiOf(key);
    return { key, label, value: k?.value ?? null, unit: k?.unit ?? null };
  };
  const stats = supportStats(input.requests, input.now);
  const repo = input.repo;
  return {
    domain: domainOf(input.appUrl),
    hub: app ? { app: app.label, state: app.status, lastSuccessAt: app.lastSuccessAt ? iso(app.lastSuccessAt) : null } : null,
    metrics,
    revenue: {
      linked: revenue.budgets.length > 0,
      year: revenue.year,
      currentQuarter: quarter,
      bars: revenue.quarters,
      yearToDateEur: revenue.yearToDateEur,
    },
    owners: [
      owner(APP_METRIC_KEYS.owners, "Inscrits"),
      owner(APP_METRIC_KEYS.ownersWithVenue, "Avec au moins un lieu publié"),
      owner(APP_METRIC_KEYS.venues, "Lieux publiés"),
      owner(APP_METRIC_KEYS.bookings, "Réservations ce mois"),
      owner(APP_METRIC_KEYS.commissions, "Commission encaissée ce mois"),
    ],
    support: {
      connected: apps.length > 0,
      open: stats.open,
      oldestOpenHours: stats.oldestOpenHours,
      medianCloseHours: stats.medianCloseHours,
      list: stats.list.slice(0, 5).map((r) => ({
        itemId: r.itemId,
        title: r.title,
        priority: r.priority,
        origin: r.origin,
        receivedAt: iso(r.receivedAt),
      })),
    },
    repo: {
      name: input.repoName,
      read: repo !== null,
      openPulls: repo?.openPulls.length ?? 0,
      failures: repo?.failures.length ?? 0,
      lastRelease: repo?.lastRelease ? { ...repo.lastRelease, at: iso(repo.lastRelease.at) } : null,
      lastCommit: repo?.lastCommit ? { ...repo.lastCommit, at: iso(repo.lastCommit.at) } : null,
    },
  };
}
