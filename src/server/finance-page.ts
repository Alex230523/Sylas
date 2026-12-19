import "server-only";
import type { Queryable } from "@/lib/db";
import { addMonths } from "@/domains/finances/format";
import { financeForecast, type FinanceForecast, type PerimeterForecast } from "@/domains/finances/forecast";
import { monthFlow, monthlyFlows } from "@/domains/finances/month-flow";
import { detectSubscriptions } from "@/domains/finances/overview";
import { forecastCards, type ForecastCard } from "@/domains/finances/projection";
import type { Subscription } from "@/domains/finances/subscriptions";
import type { MonthBar } from "@/components/finances/forecast-charts";
import type { CategoryShare } from "@/components/finances/forecast-lists";

/** Mois réels montrés avant le mois en cours (avec lui : six). */
const PAST_MONTHS = 5;

export type FinanceForecastView = {
  forecast: FinanceForecast;
  perimeter: PerimeterForecast | null;
  cards: ForecastCard[];
  bars: MonthBar[];
  categories: CategoryShare[];
  subscriptions: Subscription[];
};

/**
 * Les données de la prévision sur la page Finances (plan unique 26) : le calcul de l'étape 25 pour
 * le périmètre choisi (perso par défaut), puis ce que les quatre vues en tirent. Un seul périmètre à
 * la fois : jamais perso et club additionnés.
 */
export async function loadFinanceForecast(db: Queryable, today: string, wanted: string | undefined): Promise<FinanceForecastView> {
  const forecast = await financeForecast(db, today);
  if (forecast.state !== "ready") return { forecast, perimeter: null, cards: [], bars: [], categories: [], subscriptions: [] };
  const perimeter = forecast.perimeters.find((p) => p.id === wanted) ?? forecast.perimeters[0]!;
  const p = perimeter.projection;
  const ids = perimeter.connectorIds;
  const pastMonths = Array.from({ length: PAST_MONTHS + 1 }, (_, i) => addMonths(p.month, i - PAST_MONTHS));
  const [real, current, previous, subscriptions] = await Promise.all([
    monthlyFlows(db, ids, pastMonths, p.asOf),
    monthFlow(db, p.month, { connectorIds: ids, top: 100, until: p.asOf }),
    Promise.all([1, 2, 3].map((i) => monthFlow(db, addMonths(p.month, -i), { connectorIds: ids, top: 100 }))),
    Promise.all(ids.map((id) => detectSubscriptions(db, id, today))).then((lists) => lists.flat()),
  ]);
  const bars: MonthBar[] = [
    ...real.map((m) => {
      const isCurrent = m.month === p.month;
      return {
        month: m.month,
        incomeCents: m.incomeCents,
        spentCents: m.spentCents,
        plannedIncomeCents: isCurrent ? p.rest.incomeCents : 0,
        plannedSpentCents: isCurrent ? p.rest.spentCents : 0,
        kind: isCurrent ? ("current" as const) : ("past" as const),
        empty: m.empty && !(isCurrent && (p.rest.incomeCents || p.rest.spentCents)),
      };
    }),
    ...p.ahead.map((a) => ({
      month: a.month,
      incomeCents: 0,
      spentCents: 0,
      plannedIncomeCents: a.incomeCents,
      plannedSpentCents: a.spentCents,
      kind: "ahead" as const,
      empty: false,
    })),
  ];
  // La moyenne d'une catégorie sur les trois mois d'avant, seulement si elle y apparaît.
  const average = (name: string) => {
    const seen = previous.map((f) => f.categories.find((c) => c.name === name)?.spentCents ?? 0);
    return seen.some((v) => v > 0) ? Math.round(seen.reduce((a, b) => a + b, 0) / seen.length) : null;
  };
  return {
    forecast,
    perimeter,
    cards: forecastCards(p, "finances", perimeter.label),
    bars,
    categories: current.categories.map((c) => ({ ...c, averageCents: average(c.name) })),
    subscriptions,
  };
}
