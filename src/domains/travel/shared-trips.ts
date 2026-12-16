import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { createTaskLinkedTo, setTaskStatus } from "../tasks/tasks";
import { assetIdSchema, listTripPhotos } from "./photos";
import { personalContextId } from "./places";
import type { TripStatus } from "./format";
import { getTrip, listTrips, tripChecklist } from "./trips";

/**
 * L'espace « Vacances » des proches (lot 16, ADR 0046). Alex partage un
 * voyage avec les proches qui en sont. Ils en voient le titre, la destination,
 * les dates, l'itinéraire, la checklist et les photos ; en écriture, ils
 * ajoutent une chose à préparer et cochent la checklist. Jamais le budget,
 * les dépenses, le carnet, ni un voyage qui ne leur est pas partagé.
 * Toute lecture de l'espace passe par ici.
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

export async function listSharedTrips(db: Queryable, userId: string, today = localDate()): Promise<SharedTrip[]> {
  const ids = new Set(
    (await db.query<{ trip_item_id: string }>(`SELECT trip_item_id FROM trip_members WHERE user_id = $1`, [userId])).rows.map(
      (r) => r.trip_item_id,
    ),
  );
  return (await listTrips(db, today))
    .filter((t) => ids.has(t.id))
    .map((t) => ({ id: t.id, title: t.title, destination: t.destination, startsOn: t.startsOn, endsOn: t.endsOn, status: t.status }));
}

/** Les photos montrées : favorites d'abord, puis dans l'ordre, au plus 60. */
const PHOTO_LIMIT = 60;

export async function getSharedTrip(db: Queryable, userId: string, tripId: string, today = localDate()): Promise<SharedTripDetail | null> {
  if (!(await isShared(db, userId, tripId))) return null;
  const trip = await getTrip(db, tripId, today);
  if (!trip) return null;
  const photos = await listTripPhotos(db, tripId, 5000);
  const shown = [...photos.filter((p) => p.favorite), ...photos.filter((p) => !p.favorite)]
    .slice(0, PHOTO_LIMIT)
    .sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime());
  return {
    id: trip.id,
    title: trip.title,
    destination: trip.destination,
    startsOn: trip.startsOn,
    endsOn: trip.endsOn,
    status: trip.status,
    itinerary: trip.itinerary.map((s) => ({
      id: s.id,
      name: s.name,
      city: s.city,
      countryCode: s.countryCode,
      arriveOn: s.arriveOn,
      leaveOn: s.leaveOn,
      notes: s.notes,
    })),
    checklist: (await tripChecklist(db, tripId))
      .filter((t) => t.status !== "cancelled")
      .map((t) => ({ id: t.id, title: t.title, done: t.status === "done", dueOn: t.dueOn })),
    photos: shown.map((p) => ({ assetId: p.assetId, localDay: p.localDay, video: p.video })),
    photoCount: photos.length,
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
