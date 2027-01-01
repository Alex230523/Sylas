import type { Queryable } from "../../lib/db";
import { addDays, daysBetween, localDate } from "../../lib/time";
import { isPackLine } from "../travel/format";
import { listTrips, tripsPreparation } from "../travel/trips";
import type { WorkoutFact } from "./progress";
import { workoutFacts } from "./workouts";

/**
 * Le prochain trek, vu depuis Sport › Treks (31/12/2026, décision d'Alex : un trek à venir est un voyage).
 * Sport ne garde rien : il lit le voyage marqué « trek » le plus proche, sa préparation (la checklist du
 * voyage, dont la liste de sac) et les sorties longues des huit dernières semaines.
 */
export const LONG_HIKE_M = 10_000;
export const LONG_RUN_M = 12_000;
export const TRAINING_WINDOW_DAYS = 56;

export type TrekTraining = { longOutings: number; longestHikeKm: number | null; hikes: number };

/** Sorties longues (randonnée d'au moins 10 km, course d'au moins 12 km) et randonnées de la période. Pur. */
export function trekTraining(facts: readonly WorkoutFact[], today: string): TrekTraining {
  const since = addDays(today, -TRAINING_WINDOW_DAYS);
  const recent = facts.filter((f) => f.day >= since && f.day <= today);
  const hikes = recent.filter((f) => f.sport === "hiking");
  const long = recent.filter(
    (f) => (f.sport === "hiking" && (f.distanceM ?? 0) >= LONG_HIKE_M) || (f.sport === "running" && (f.distanceM ?? 0) >= LONG_RUN_M),
  );
  const longest = Math.max(0, ...hikes.map((f) => f.distanceM ?? 0));
  return { longOutings: long.length, longestHikeKm: longest > 0 ? Math.round(longest / 100) / 10 : null, hikes: hikes.length };
}

export type NextTrek = {
  tripId: string;
  title: string;
  destination: string | null;
  startsOn: string | null;
  endsOn: string | null;
  days: number | null;
  /** Jours avant le départ ; 0 le jour même, négatif en cours de route, null sans dates. */
  daysLeft: number | null;
  /** Lignes de la checklist faites sur le total ; null sans checklist. */
  preparation: { done: number; total: number } | null;
  /** Les objets du sac (lignes « Sac : … ») faits sur le total ; null sans liste de sac. */
  pack: { done: number; total: number; open: string[] } | null;
  training: TrekTraining;
};

/** Le voyage marqué « trek » en cours ou à venir le plus proche (une idée sans dates passe après) ; null sinon. */
export async function nextTrek(db: Queryable, today = localDate()): Promise<NextTrek | null> {
  const trips = (await listTrips(db, today)).filter((t) => t.trek && t.status !== "past");
  const trip = trips[0];
  if (!trip) return null;
  const [preparation, facts, pack] = await Promise.all([
    tripsPreparation(db, [trip.id]),
    workoutFacts(db, { from: addDays(today, -TRAINING_WINDOW_DAYS), to: today }),
    db.query<{ title: string; done: boolean }>(
      `SELECT i.title, (t.status = 'done') AS done
         FROM item_links l
         JOIN items i ON i.id = l.from_item_id AND i.kind = 'task' AND i.archived_at IS NULL
         JOIN tasks t ON t.item_id = i.id
        WHERE l.to_item_id = $1 AND l.relation = 'prepares' AND t.status <> 'cancelled'
        ORDER BY i.title`,
      [trip.id],
    ),
  ]);
  const prep = preparation.get(trip.id) ?? null;
  const lines = pack.rows.filter((r) => isPackLine(r.title));
  // « Sac : frontale — GR fictif » : on montre l'objet, sans le préfixe ni le nom du voyage.
  const short = (title: string) =>
    title
      .replace(/^Sac : /, "")
      .replace(/ — .*$/, "")
      .trim();
  return {
    tripId: trip.id,
    title: trip.title,
    destination: trip.destination,
    startsOn: trip.startsOn,
    endsOn: trip.endsOn,
    days: trip.startsOn && trip.endsOn ? daysBetween(trip.startsOn, trip.endsOn) + 1 : null,
    daysLeft: trip.startsOn ? daysBetween(today, trip.startsOn) : null,
    preparation: prep ? { done: prep.done, total: prep.total } : null,
    pack: lines.length
      ? { done: lines.filter((l) => l.done).length, total: lines.length, open: lines.filter((l) => !l.done).map((l) => short(l.title)) }
      : null,
    training: trekTraining(facts, today),
  };
}
