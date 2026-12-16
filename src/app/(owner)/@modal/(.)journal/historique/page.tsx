import { HabitHistory } from "@/components/journal/habit-history";
import { RouteDialog } from "@/components/route-dialog";
import { HABIT_PERIODS, type HabitPeriod } from "@/domains/journal/format";
import { habitHistory } from "@/domains/journal/habits";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

/** L'historique des habitudes en fenêtre, ouvert depuis Aujourd'hui (lot 14B). */
export default async function HabitHistoryModal({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const value = (await searchParams).periode;
  const period: HabitPeriod = value && value in HABIT_PERIODS ? (value as HabitPeriod) : "14j";
  const pool = getPool();
  const [days14, month, year] = await Promise.all([habitHistory(pool, "14j"), habitHistory(pool, "mois"), habitHistory(pool, "annee")]);
  const views = { "14j": days14, mois: month, annee: year };
  return (
    <RouteDialog labelledBy="hh-title">
      <HabitHistory views={views} period={period} asPage={false} />
    </RouteDialog>
  );
}
