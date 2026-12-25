import { allTripsSport } from "./trip-sources";
import type { Queryable } from "../../lib/db";
import { isModuleEnabled } from "../../lib/modules/settings";
import type { StatsExtras, TripMoney } from "./stats";
import { tripSpending } from "./trips";
import { tripPhotoCounts } from "./year-review-store";

/**
 * Ce que les statistiques de l'atlas lisent ailleurs que dans les lieux et
 * les voyages (lot 12) : les dépenses rattachées aux voyages (module
 * Finances) et le nombre de photos (Immich). Lecture seule. Module Finances
 * éteint : aucune dépense n'est lue, et la statistique le dit.
 */
export async function loadStatsExtras(db: Queryable, today: string): Promise<StatsExtras> {
  const photos = await tripPhotoCounts(db);
  const sport = await allTripsSport(db, today);
  if (!(await isModuleEnabled(db, "finances"))) return { money: null, photos, sport };
  const trips = (
    await db.query<{ id: string; budget_cents: string | null; currency: string; fx_rate: string | null }>(
      `SELECT t.item_id::text AS id, t.budget_cents::text, t.currency, t.fx_rate::text FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.starts_on IS NOT NULL AND t.starts_on <= $1::date`,
      [today],
    )
  ).rows;
  const money: Record<string, TripMoney> = {};
  for (const trip of trips) {
    const spending = await tripSpending(db, trip.id, today);
    money[trip.id] = {
      spentCents: spending.spentCents,
      budgetCents: trip.budget_cents === null ? null : Number(trip.budget_cents),
      currency: trip.currency,
      rate: trip.fx_rate === null ? null : Number(trip.fx_rate),
      // Sans libellé : seulement de quoi ne pas compter deux fois une dépense reliée à deux voyages.
      parts: spending.linked.map((t) => ({ id: t.itemId, cents: -t.amountCents })),
    };
  }
  return { money, photos, sport };
}
