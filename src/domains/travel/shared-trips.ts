import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { createTaskLinkedTo, setTaskStatus } from "../tasks/tasks";
import { assetIdSchema } from "./photos";
import { personalContextId } from "./places";
import { tripStatus, type TripStatus } from "./format";
import { listTrips, tripChecklist } from "./trips";

/**
 * L'espace « Vacances » des proches (lot 16, ADR 0046). Alex partage un
 * voyage avec les proches qui en sont. Ils en voient le titre, la destination,
 * les dates, l'itinéraire, la checklist et les photos ; en écriture, ils
 * ajoutent une chose à préparer et cochent la checklist. Jamais le budget,
 * les dépenses, le carnet, ni un voyage qui ne leur est pas partagé.
 * Toute lecture de l'espace passe par ici, sous le rôle des proches
 * (`withMemberScope`, migration 0041).
 */

// ── Ce qu'Alex décide ──────────────────────────────────────────────────

export type TripSharing = {
  id: string;
  title: string;
  startsOn: string | null;
  endsOn: string | null;
  status: TripStatus;
  memberIds: string[];
};

/** Les voyages à venir, en cours ou en idée, plus ceux déjà partagés (Réglages › Proches). */
export async function tripsForSharing(db: Queryable, today = localDate()): Promise<TripSharing[]> {
  const shared = new Map<string, string[]>();
  for (const r of (
    await db.query<{ trip_item_id: string; user_id: string }>(`SELECT trip_item_id, user_id FROM trip_members ORDER BY added_at`)
  ).rows) {
    shared.set(r.trip_item_id, [...(shared.get(r.trip_item_id) ?? []), r.user_id]);
  }
  return (await listTrips(db, today))
    .filter((t) => t.status !== "past" || shared.has(t.id))
    .map((t) => ({
      id: t.id,
      title: t.title,
      startsOn: t.startsOn,
      endsOn: t.endsOn,
      status: t.status,
      memberIds: shared.get(t.id) ?? [],
    }));
}

export const tripShareSchema = z.object({ tripId: z.uuid(), userIds: z.array(z.string().min(1).max(100)).max(5) });

/** Les proches avec qui ce voyage est partagé (la liste remplace l'ancienne). */
export async function shareTrip(
  db: Queryable,
  input: z.input<typeof tripShareSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  const data = tripShareSchema.parse(input);
  const userIds = [...new Set(data.userIds)];
  await withTransaction(db, async (client) => {
    const trip = await client.query(
      `SELECT 1 FROM trips t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL`,
      [data.tripId],
    );
    if (!trip.rowCount) throw new AppError("NOT_FOUND", "voyage introuvable");
    const members = await client.query(`SELECT 1 FROM "user" WHERE id = ANY($1::text[]) AND role = 'member'`, [userIds]);
    if (members.rowCount !== userIds.length) throw new AppError("NOT_FOUND", "proche introuvable");
    await client.query(`DELETE FROM trip_members WHERE trip_item_id = $1 AND NOT (user_id = ANY($2::text[]))`, [data.tripId, userIds]);
    await client.query(`INSERT INTO trip_members (trip_item_id, user_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`, [
      data.tripId,
      userIds,
    ]);
    await emitEvent(client, { type: "member.trip_shared", actor, itemId: data.tripId, payload: { members: userIds.length } });
    await audit(client, { actor, action: "members.trip_shared", target: data.tripId, details: { members: userIds.length }, ...meta });
  });
}

// ── Ce que le proche voit ──────────────────────────────────────────────

export type SharedTrip = {
  id: string;
  title: string;
  destination: string | null;
  startsOn: string | null;
  endsOn: string | null;
  status: TripStatus;
};
export type SharedTripDetail = SharedTrip & {
  itinerary: {
    id: string;
    name: string;
    city: string | null;
    countryCode: string | null;
    arriveOn: string | null;
    leaveOn: string | null;
    notes: string | null;
  }[];
  checklist: { id: string; title: string; done: boolean; dueOn: string | null }[];
  photos: { assetId: string; localDay: string; video: boolean }[];
  photoCount: number;
};

async function isShared(db: Queryable, userId: string, tripId: string): Promise<boolean> {
  if (!z.uuid().safeParse(tripId).success) return false;
  return Boolean(
    (
      await db.query(
        `SELECT 1 FROM trip_members m JOIN items i ON i.id = m.trip_item_id WHERE m.trip_item_id = $1 AND m.user_id = $2 AND i.archived_at IS NULL`,
        [tripId, userId],
      )
    ).rowCount,
  );
}

/*
 * Les lectures ci-dessous choisissent leurs colonnes : ce sont exactement
 * celles que la base accorde au rôle des proches (migration 0041). Elles
 * tournent sous `withMemberScope` ; une colonne de plus (budget, carnet)
 * serait refusée par PostgreSQL avant d'arriver à l'écran.
 */
type TripRow = { item_id: string; title: string; destination: string | null; starts_on: string | null; ends_on: string | null };

function toSharedTrip(r: TripRow, today: string): SharedTrip {
  return {
    id: r.item_id,
    title: r.title,
    destination: r.destination,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    status: tripStatus({ startsOn: r.starts_on, endsOn: r.ends_on }, today),
  };
}

const TRIP_COLUMNS = `t.item_id, i.title, t.destination, t.starts_on::text AS starts_on, t.ends_on::text AS ends_on`;

export async function listSharedTrips(db: Queryable, userId: string, today = localDate()): Promise<SharedTrip[]> {
  const rows = await db.query<TripRow>(
    `SELECT ${TRIP_COLUMNS} FROM trip_members m JOIN trips t ON t.item_id = m.trip_item_id JOIN items i ON i.id = t.item_id
      WHERE m.user_id = $1 AND i.archived_at IS NULL`,
    [userId],
  );
  const order: Record<TripStatus, number> = { ongoing: 0, upcoming: 1, idea: 2, past: 3 };
  return rows.rows
    .map((r) => toSharedTrip(r, today))
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] || (a.startsOn ?? "").localeCompare(b.startsOn ?? "") || a.title.localeCompare(b.title, "fr"),
    );
}

/** Les photos montrées : favorites d'abord, puis dans l'ordre, au plus 60. */
const PHOTO_LIMIT = 60;

export async function getSharedTrip(db: Queryable, userId: string, tripId: string, today = localDate()): Promise<SharedTripDetail | null> {
  if (!(await isShared(db, userId, tripId))) return null;
  const row = (
    await db.query<TripRow>(
      `SELECT ${TRIP_COLUMNS} FROM trips t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL`,
      [tripId],
    )
  ).rows[0];
  if (!row) return null;
  const stops = await db.query<{
    id: string;
    name: string;
    city: string | null;
    country_code: string | null;
    arrive_on: string | null;
    leave_on: string | null;
    notes: string | null;
  }>(
    `SELECT s.id, pi.title AS name, p.city, p.country_code, s.arrive_on::text AS arrive_on, s.leave_on::text AS leave_on, s.notes
       FROM trip_stops s JOIN places p ON p.item_id = s.place_id JOIN items pi ON pi.id = s.place_id
      WHERE s.trip_id = $1 ORDER BY s.position, s.id`,
    [tripId],
  );
  const checklist = await db.query<{ id: string; title: string; status: string; due_on: string | null }>(
    `SELECT i.id, i.title, t.status, t.due_on::text AS due_on
       FROM item_links l JOIN items i ON i.id = l.from_item_id JOIN tasks t ON t.item_id = i.id
      WHERE l.to_item_id = $1 AND l.relation = 'prepares' AND i.kind = 'task' AND i.archived_at IS NULL AND t.status <> 'cancelled'`,
    [tripId],
  );
  const photos = await db.query<{ asset_id: string; taken_at: Date; local_day: string; video: boolean; favorite: boolean }>(
    `SELECT asset_id, taken_at, local_day::text AS local_day, video, favorite FROM trip_photos WHERE trip_id = $1 ORDER BY taken_at, asset_id LIMIT 5000`,
    [tripId],
  );
  const shown = [...photos.rows.filter((p) => p.favorite), ...photos.rows.filter((p) => !p.favorite)]
    .slice(0, PHOTO_LIMIT)
    .sort((a, b) => a.taken_at.getTime() - b.taken_at.getTime());
  return {
    ...toSharedTrip(row, today),
    itinerary: stops.rows.map((s) => ({
      id: s.id,
      name: s.name,
      city: s.city,
      countryCode: s.country_code,
      arriveOn: s.arrive_on,
      leaveOn: s.leave_on,
      notes: s.notes,
    })),
    checklist: checklist.rows
      .map((t) => ({ id: t.id, title: t.title, done: t.status === "done", dueOn: t.due_on }))
      .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || a.title.localeCompare(b.title, "fr")),
    photos: shown.map((p) => ({ assetId: p.asset_id, localDay: p.local_day, video: p.video })),
    photoCount: photos.rowCount ?? 0,
  };
}

/** Une photo d'un voyage partagé avec ce proche (la route des vignettes ne sert rien d'autre). */
export async function isSharedTripPhoto(db: Queryable, userId: string, tripId: string, assetId: string): Promise<boolean> {
  if (!assetIdSchema.safeParse(assetId).success || !(await isShared(db, userId, tripId))) return false;
  return Boolean((await db.query(`SELECT 1 FROM trip_photos WHERE trip_id = $1 AND asset_id = $2`, [tripId, assetId])).rowCount);
}

// ── Ce que le proche fait (espace en écriture) ─────────────────────────

async function assertShared(db: Queryable, userId: string, tripId: string): Promise<void> {
  if (!(await isShared(db, userId, tripId))) throw new AppError("NOT_FOUND", "voyage introuvable");
}

export const sharedChecklistItemSchema = z.object({ tripId: z.uuid(), title: z.string().trim().min(1).max(200) });

/** Une chose à préparer, ajoutée par le proche : une tâche reliée au voyage, chez Alex aussi. */
export async function addSharedChecklistItem(
  db: Queryable,
  userId: string,
  input: z.input<typeof sharedChecklistItemSchema>,
  actor: Actor,
): Promise<{ id: string }> {
  const data = sharedChecklistItemSchema.parse(input);
  return withTransaction(db, async (client) => {
    await assertShared(client, userId, data.tripId);
    const task = await createTaskLinkedTo(
      client,
      { title: data.title, contextId: await personalContextId(client) },
      { itemId: data.tripId, relation: "prepares" },
      actor,
    );
    return { id: task.id };
  });
}

export const sharedChecklistToggleSchema = z.object({ tripId: z.uuid(), taskId: z.uuid(), done: z.boolean() });

/** Cocher (ou décocher) une ligne de la checklist d'un voyage partagé ; rien d'autre. */
export async function toggleSharedChecklistItem(
  db: Queryable,
  userId: string,
  input: z.input<typeof sharedChecklistToggleSchema>,
  actor: Actor,
): Promise<void> {
  const data = sharedChecklistToggleSchema.parse(input);
  await withTransaction(db, async (client) => {
    await assertShared(client, userId, data.tripId);
    const line = (await tripChecklist(client, data.tripId)).find((t) => t.id === data.taskId && t.status !== "cancelled");
    if (!line) throw new AppError("NOT_FOUND", "ligne introuvable");
    if ((line.status === "done") === data.done) return;
    await setTaskStatus(client, data.taskId, data.done ? "done" : "todo", actor);
  });
}
