import { notFound, redirect } from "next/navigation";
import { JournalDayView } from "@/components/journal/day-view";
import { isLocalDate, localDate } from "@/lib/time";
import { requireOwnerPage } from "@/server/session";
import { loadJournalDay } from "../day-data";

export const metadata = { title: "Journal d'un jour" };

/** Une journée passée du journal : /journal/AAAA-MM-JJ (aujourd'hui renvoie vers /journal ; pas de jour à venir). */
export default async function JournalDayPage({ params }: { params: Promise<{ jour: string }> }) {
  await requireOwnerPage();
  const { jour } = await params;
  if (!isLocalDate(jour)) notFound();
  const today = localDate();
  if (jour === today) redirect("/journal");
  if (jour > today) notFound();
  return <JournalDayView data={await loadJournalDay(jour)} />;
}
