import type { Queryable } from "../../lib/db";
import { addDays } from "../../lib/time";

/**
 * Ce que lisent les rappels de l'atlas (lot 8 ; les règles sont dans
 * `src/automations/travel-reminders.ts`) : les voyages qui partent bientôt,
 * ceux qui viennent de finir, ce qui attend Alex. Et la mémoire de ce qui a
 * déjà été rappelé : un rappel ne se dit qu'une fois.
 */
export type ReminderKind = "before_departure" | "after_return" | "to_confirm";

/** Retient qu'un rappel est fait. `false` : il l'était déjà. */
export async function claimReminder(db: Queryable, kind: ReminderKind, key: string): Promise<boolean> {
  return (
    ((await db.query(`INSERT INTO travel_reminders (kind, key) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [kind, key])).rowCount ?? 0) > 0
  );
}

/** `$3` : la sorte de rappel. */
const NOT_REMINDED = `NOT EXISTS (SELECT 1 FROM travel_reminders r WHERE r.kind = $3 AND r.key = t.item_id::text)`;

export type DepartingTrip = { id: string; title: string; startsOn: string; countries: string[] };

/** Les voyages qui partent dans les `days` prochains jours (pas aujourd'hui), pas encore rappelés, avec les pays de leurs étapes. */
export async function tripsLeavingSoon(db: Queryable, today: string, days = 7): Promise<DepartingTrip[]> {
  return (
    await db.query<{ id: string; title: string; starts_on: string; countries: string[] }>(
      `SELECT t.item_id::text AS id, i.title, t.starts_on::text,
              ARRAY(SELECT DISTINCT p.country_code FROM trip_stops s JOIN places p ON p.item_id = s.place_id
                     WHERE s.trip_id = t.item_id AND p.country_code IS NOT NULL ORDER BY 1) AS countries
         FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.starts_on > $1::date AND t.starts_on <= $2::date AND ${NOT_REMINDED}
        ORDER BY t.starts_on, t.item_id`,
      [today, addDays(today, days), "before_departure" satisfies ReminderKind],
    )
  ).rows.map((r) => ({ id: r.id, title: r.title, startsOn: r.starts_on, countries: r.countries }));
}

/** Les voyages finis depuis `days` jours au plus (pas aujourd'hui), pas encore rappelés. */
export async function tripsJustEnded(db: Queryable, today: string, days = 7): Promise<{ id: string; title: string; endsOn: string }[]> {
  return (
    await db.query<{ id: string; title: string; ends_on: string }>(
      `SELECT t.item_id::text AS id, i.title, t.ends_on::text
         FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.ends_on < $1::date AND t.ends_on >= $2::date AND ${NOT_REMINDED}
        ORDER BY t.ends_on, t.item_id`,
      [today, addDays(today, -days), "after_return" satisfies ReminderKind],
    )
  ).rows.map((r) => ({ id: r.id, title: r.title, endsOn: r.ends_on }));
}

/** Alex se sert-il de Pin Traveler ? Vrai dès qu'un lot d'import n'est pas annulé. */
export async function usesPinTraveler(db: Queryable): Promise<boolean> {
  return (
    ((await db.query(`SELECT 1 FROM travel_import_batches WHERE source = 'pin_traveler' AND undone_at IS NULL LIMIT 1`)).rowCount ?? 0) > 0
  );
}

/** Ce qui attend Alex dans l'atlas : lieux « à confirmer », dépôts du Mac en attente depuis plus de `staleDays` jours. */
export async function atlasBacklog(db: Queryable, staleDays = 3): Promise<{ toConfirm: number; staleDeposits: number }> {
  const row = (
    await db.query<{ to_confirm: number; stale: number }>(
      `SELECT (SELECT count(*)::int FROM places p JOIN items i ON i.id = p.item_id
                WHERE i.archived_at IS NULL AND p.presence = 'to_confirm' AND p.first_visited_on IS NULL) AS to_confirm,
              (SELECT count(*)::int FROM travel_import_deposits
                WHERE status = 'pending' AND received_at < now() - make_interval(days => $1)) AS stale`,
      [staleDays],
    )
  ).rows[0]!;
  return { toConfirm: row.to_confirm, staleDeposits: row.stale };
}
