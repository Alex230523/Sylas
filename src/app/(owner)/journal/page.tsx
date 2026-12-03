import { JournalDayView } from "@/components/journal/day-view";
import { localDate } from "@/lib/time";
import { requireOwnerPage } from "@/server/session";
import { loadJournalDay } from "./day-data";

export const metadata = { title: "Journal" };

/**
 * Journal du jour (lot 5, ADR 0029) : habitudes, journée notée par SYLAS,
 * humeur et texte. Le rappel du soir (21 h 30) ouvre cette page.
 */
export default async function JournalPage() {
  await requireOwnerPage();
  return <JournalDayView data={await loadJournalDay(localDate())} />;
}
