import { HabitHistory } from "@/components/journal/habit-history";
import { HABIT_PERIODS, type HabitPeriod } from "@/domains/journal/format";
import { loadHabitHistory } from "@/server/habit-history";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Historique des habitudes" };

const periodOf = (value: string | undefined): HabitPeriod => (value && value in HABIT_PERIODS ? (value as HabitPeriod) : "14j");

/** L'historique des habitudes en page entière (lot 14B). */
export default async function HabitHistoryPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  const session = await requireOwnerPage();
  const period = periodOf((await searchParams).periode);
  const { views, today, healthLocked } = await loadHabitHistory(session);
  return (
    <section className="panel" aria-labelledby="hh-title">
      <HabitHistory views={views} period={period} today={today} healthLocked={healthLocked} asPage />
    </section>
  );
}
