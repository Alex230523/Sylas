import { HabitHistory } from "@/components/journal/habit-history";
import { RouteDialog } from "@/components/route-dialog";
import { HABIT_PERIODS, type HabitPeriod } from "@/domains/journal/format";
import { loadHabitHistory } from "@/server/habit-history";
import { requireOwnerPage } from "@/server/session";

/** L'historique des habitudes en fenêtre, ouvert depuis Aujourd'hui (lot 14B). */
export default async function HabitHistoryModal({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  const session = await requireOwnerPage();
  const value = (await searchParams).periode;
  const period: HabitPeriod = value && value in HABIT_PERIODS ? (value as HabitPeriod) : "14j";
  const { views, today, healthLocked } = await loadHabitHistory(session);
  return (
    <RouteDialog labelledBy="hh-title">
      <HabitHistory views={views} period={period} today={today} healthLocked={healthLocked} asPage={false} />
    </RouteDialog>
  );
}
