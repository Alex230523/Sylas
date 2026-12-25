import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { countryName } from "./countries";
import { nightsBetween } from "./format";
import { photoDays } from "./photos";
import { getTrip, tripSpending } from "./trips";

/**
 * Carnet de voyage (ADR 0030) : à la fin d'un voyage, Claude (Sonnet) écrit
 * un brouillon à partir des FAITS du voyage — étapes, photos par jour et par
 * ville, billets, dépenses par catégorie — puis Alex le réécrit à sa façon.
 *
 * Un texte d'Alex n'est jamais remplacé par un brouillon. Aucune image ne part
 * chez Claude : seulement des nombres de photos et des noms de villes.
 */
export type JournalTicket = { category: string; title: string; day: string };

export type JournalFacts = {
  title: string;
  destination: string | null;
  startsOn: string;
  endsOn: string;
  nights: number;
  stops: {
    name: string;
    city: string | null;
    country: string | null;
    arriveOn: string | null;
    leaveOn: string | null;
    notes: string | null;
  }[];
  days: { day: string; photos: number; cities: string[] }[];
  spending: {
    spentCents: number;
    budgetCents: number | null;
    currency: string;
    rate?: number | null;
    categories: { name: string; cents: number }[];
  } | null;
  tickets: JournalTicket[];
};

/**
 * Les faits d'un voyage daté. Les billets viennent du Hall of Fame : c'est
 * l'appelant (la règle « Carnet de voyage ») qui les passe, pour que les deux
 * modules ne dépendent pas l'un de l'autre dans les deux sens.
 */
export async function journalFacts(
  db: Queryable,
  tripId: string,
  tickets: readonly JournalTicket[],
  today = localDate(),
): Promise<JournalFacts> {
  const trip = await getTrip(db, tripId, today);
  if (!trip) throw new AppError("NOT_FOUND", "voyage introuvable");
  if (!trip.startsOn || !trip.endsOn) throw new AppError("INVALID_INPUT", "un carnet demande des dates");
  const spending = await tripSpending(db, tripId, today);
  const byCategory = new Map<string, number>();
  for (const t of spending.linked) {
    const name = t.categoryName?.split(" › ").pop() ?? "Sans catégorie";
    byCategory.set(name, (byCategory.get(name) ?? 0) - t.amountCents);
  }
  return {
    title: trip.title,
    destination: trip.destination,
    startsOn: trip.startsOn,
    endsOn: trip.endsOn,
    nights: nightsBetween(trip.startsOn, trip.endsOn),
    stops: trip.itinerary.map((s) => ({
      name: s.name,
      city: s.city,
      country: s.countryCode ? countryName(s.countryCode) : null,
      arriveOn: s.arriveOn,
      leaveOn: s.leaveOn,
      notes: s.notes,
    })),
    days: await photoDays(db, tripId),
    spending:
      spending.linked.length || trip.budgetCents !== null
        ? {
            spentCents: spending.spentCents,
            budgetCents: trip.budgetCents,
            currency: trip.currency,
            rate: trip.fxRate,
            categories: [...byCategory.entries()]
              .map(([name, cents]) => ({ name, cents }))
              .filter((c) => c.cents > 0)
              .sort((a, b) => b.cents - a.cents)
              .slice(0, 5),
          }
        : null,
    tickets: [...tickets].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 30),
  };
}

/** Assez de matière pour écrire ? Au moins une étape, une photo ou un billet. */
export function hasJournalMaterial(facts: JournalFacts): boolean {
  return facts.stops.length > 0 || facts.days.length > 0 || facts.tickets.length > 0;
}

export const journalTextSchema = z.string().trim().min(1).max(20_000);

/**
 * Brouillon de Claude. Rien n'est écrit si Alex a déjà son propre texte :
 * retourne `false` dans ce cas.
 */
export async function saveJournalDraft(db: Queryable, tripId: string, text: string, actor: Actor, automatic: boolean): Promise<boolean> {
  const body = journalTextSchema.parse(text);
  return withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE trips SET journal = $2, journal_source = 'claude', journal_at = now()
        WHERE item_id = $1 AND (journal IS NULL OR journal_source = 'claude')
          AND EXISTS (SELECT 1 FROM items WHERE id = $1 AND archived_at IS NULL)`,
      [tripId, body],
    );
    if (!updated.rowCount) return false;
    await emitEvent(client, { type: "travel.journal_drafted", actor, itemId: tripId, payload: { automatic } });
    return true;
  });
}

/** Texte d'Alex (vide : le carnet est effacé, un nouveau brouillon redevient possible). */
export async function saveJournal(db: Queryable, tripId: string, text: string | null, actor: Actor): Promise<void> {
  const body = text?.trim() ? journalTextSchema.parse(text) : null;
  await withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE trips SET journal = $2, journal_source = CASE WHEN $2::text IS NULL THEN NULL ELSE 'alex' END,
              journal_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END
        WHERE item_id = $1 AND EXISTS (SELECT 1 FROM items WHERE id = $1 AND archived_at IS NULL)`,
      [tripId, body],
    );
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "voyage introuvable");
    await emitEvent(client, { type: "item.updated", actor, itemId: tripId, payload: { fields: ["journal"] } });
  });
}

/**
 * Voyages finis depuis 1 à 14 jours sans carnet : candidats de la règle
 * « Carnet de voyage ». `photosReadAfterEnd` dit si les photos ont été relues
 * après le dernier jour (sinon la règle attend Immich, s'il est branché).
 */
export async function tripsAwaitingJournal(
  db: Queryable,
  today = localDate(),
): Promise<{ id: string; title: string; endsOn: string; photosReadAfterEnd: boolean }[]> {
  return (
    await db.query<{ item_id: string; title: string; ends_on: string; read_after: boolean }>(
      `SELECT t.item_id, i.title, t.ends_on::text,
              coalesce(t.photos_synced_at >= (t.ends_on + 1)::timestamp AT TIME ZONE 'Europe/Brussels', false) AS read_after
         FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.journal IS NULL AND t.ends_on < $1::date AND t.ends_on >= $1::date - 14
        ORDER BY t.ends_on, t.item_id`,
      [today],
    )
  ).rows.map((r) => ({ id: r.item_id, title: r.title, endsOn: r.ends_on, photosReadAfterEnd: r.read_after }));
}
