import type { Queryable } from "../../lib/db";
import { addDays, localDate } from "../../lib/time";
import type { Sport } from "./format";
import { overview, sectionOf, type Overview, type Period, type SportSection } from "./overview";
import { listWorkouts, rotationState, workoutFacts } from "./workouts";

/**
 * Plan unique 39 : les données d'une section de Sport (Salle, Course, Autres)
 * — l'aperçu de ses seules séances et leur liste. Prévu et réalisé ne
 * concernent que la salle, où vivent la rotation et les jours d'entraînement.
 */
export type SectionData = {
  overview: Overview;
  workouts: {
    id: string;
    title: string;
    sport: Sport;
    day: string;
    durationSeconds: number | null;
    distanceM: number | null;
    elevationGainM: number | null;
  }[];
};

export async function sectionData(db: Queryable, section: SportSection, period: Period, today = localDate()): Promise<SectionData> {
  const [facts, state] = await Promise.all([
    workoutFacts(db, { from: addDays(today, -(2 * period - 1)), to: today }),
    rotationState(db, today),
  ]);
  const mine = facts.filter((f) => sectionOf(f) === section);
  const salle = section === "salle";
  const summary = overview(
    mine,
    period,
    today,
    salle ? state.trainingWeekdays : [],
    salle ? state.pending.map((w) => localDate(w.startedAt)) : [],
  );
  const ids = new Set(mine.filter((f) => f.day >= summary.from).map((f) => f.itemId));
  const workouts = (await listWorkouts(db, { from: summary.from, to: today, status: "done", limit: 500 }))
    .filter((w) => ids.has(w.id))
    .map((w) => ({
      id: w.id,
      title: w.title,
      sport: w.sport,
      day: localDate(w.startedAt),
      durationSeconds: w.durationSeconds,
      distanceM: w.distanceM,
      elevationGainM: w.elevationGainM,
    }));
  return { overview: summary, workouts };
}
