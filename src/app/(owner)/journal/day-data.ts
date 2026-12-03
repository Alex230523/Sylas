import "server-only";
import { addDays, localDate } from "@/lib/time";
import { gatherDay, getEntry, listEntryDays, moodSeries } from "@/domains/journal/entries";
import { habitBoard } from "@/domains/journal/habits";
import type { JournalDayData } from "@/components/journal/day-view";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * Données d'une journée du journal, pour /journal et /journal/AAAA-MM-JJ :
 * l'entrée (déchiffrée), les habitudes de ce jour-là, la journée notée (ou
 * telle qu'elle est connue si elle ne l'est pas encore), l'humeur des 30
 * derniers jours et les entrées récentes.
 */
export async function loadJournalDay(day: string): Promise<JournalDayData> {
  const pool = getPool();
  const today = localDate();
  const [entry, habits, moods, recent] = await Promise.all([
    getEntry(pool, getKeyring(), day),
    habitBoard(pool, day),
    moodSeries(pool, today, 30),
    listEntryDays(pool, addDays(today, -60), today),
  ]);
  const facts = entry?.facts ?? (await gatherDay(pool, day));
  return { day, today, entry, facts, habits, moods, recent };
}
