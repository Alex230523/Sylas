import { HabitHistory } from "@/components/journal/habit-history";
import { HABIT_PERIODS, type HabitPeriod } from "@/domains/journal/format";
import { habitHistory } from "@/domains/journal/habits";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Historique des habitudes" };

const periodOf = (value: string | undefined): HabitPeriod => (value && value in HABIT_PERIODS ? (value as HabitPeriod) : "14j");

/** L'historique des habitudes en page entière (lot 14B). */
export default async function HabitHistoryPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const period = periodOf((await searchParams).periode);
  const pool = getPool();
  const [days14, month, year] = await Promise.all([habitHistory(pool, "14j"), habitHistory(pool, "mois"), habitHistory(pool, "annee")]);
  const views = { "14j": days14, mois: month, annee: year };
  return (
    <section className="panel" aria-labelledby="hh-title">
      <HabitHistory views={views} period={period} asPage />
    </section>
  );
}
