import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { isLocalDate, localDate } from "../../lib/time";
import { personalContextId } from "../travel/places";
import type { BucketDetails } from "./bucket-format";

/**
 * Bucket list (ADR 0031) : la liste « Lore » importée de Notion au lot 1,
 * des éléments `goal` avec `metadata.list = "lore"`. Cochée dans
 * `metadata.done` (et `metadata.doneOn`, le jour où Alex l'a cochée).
 * Cocher une ligne émet `hof.bucket_checked` : la règle des trophées en fait un trophée.
 */
export type BucketItem = { id: string; title: string; done: boolean; doneOn: string | null; source: string; createdAt: Date };

type Row = { id: string; title: string; metadata: Record<string, unknown>; source: string; created_at: Date };

const toBucketItem = (r: Row): BucketItem => ({
  id: r.id,
  title: r.title,
  done: r.metadata.done === true,
  doneOn: typeof r.metadata.doneOn === "string" && isLocalDate(r.metadata.doneOn) ? r.metadata.doneOn : null,
  source: r.source,
  createdAt: r.created_at,
});

const BUCKET_WHERE = `i.kind = 'goal' AND i.metadata->>'list' = 'lore' AND i.archived_at IS NULL`;

/** À faire d'abord (les plus anciennes en tête), puis faites (les plus récentes en tête). */
export async function listBucket(db: Queryable): Promise<BucketItem[]> {
  const rows = await db.query<Row>(`SELECT i.id, i.title, i.metadata, i.source, i.created_at FROM items i WHERE ${BUCKET_WHERE}`);
  const items = rows.rows.map(toBucketItem);
  return [
    ...items.filter((b) => !b.done).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.title.localeCompare(b.title, "fr")),
    ...items.filter((b) => b.done).sort((a, b) => (b.doneOn ?? "").localeCompare(a.doneOn ?? "") || a.title.localeCompare(b.title, "fr")),
  ];
}

export async function getBucketItem(db: Queryable, id: string): Promise<BucketItem | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<Row>(`SELECT i.id, i.title, i.metadata, i.source, i.created_at FROM items i WHERE i.id = $1 AND ${BUCKET_WHERE}`, [id])
  ).rows[0];
  return row ? toBucketItem(row) : null;
}

const title = z.string().trim().min(1).max(300);

export async function addBucketItem(db: Queryable, text: string, actor: Actor): Promise<string> {
  const value = title.parse(text);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "goal",
        title: value,
        contextId: await personalContextId(client),
        metadata: { list: "lore", done: false, module: "hall-of-fame" },
      },
      actor,
    );
    return item.id;
  });
}

/** Coche (ou décoche) une ligne ; cochée aujourd'hui sauf jour donné. */
export async function setBucketDone(db: Queryable, id: string, done: boolean, actor: Actor, on = localDate()): Promise<void> {
  if (!isLocalDate(on)) throw new AppError("INVALID_INPUT", "date invalide");
  await withTransaction(db, async (client) => {
    const current = await getBucketItem(client, id);
    if (!current) throw new AppError("NOT_FOUND", "ligne de la bucket list introuvable");
    if (current.done === done) return;
    const item = (await getItem(client, id))!;
    const metadata = { ...item.metadata, done, doneOn: done ? on : null };
    await updateItem(client, id, { metadata }, actor, { emit: false });
    // Une destination de Notion suit la coche : vécue, ou revenue à l'envie.
    await client.query(`UPDATE bucket_details SET status = $2 WHERE item_id = $1 AND (status = 'done') <> $3`, [
      id,
      done ? "done" : "want",
      done,
    ]);
    await emitEvent(client, { type: "hof.bucket_checked", actor, itemId: id, payload: { done } });
  });
}

export async function renameBucketItem(db: Queryable, id: string, text: string, actor: Actor): Promise<void> {
  if (!(await getBucketItem(db, id))) throw new AppError("NOT_FOUND", "ligne de la bucket list introuvable");
  await updateItem(db, id, { title: title.parse(text) }, actor);
}

export async function removeBucketItem(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getBucketItem(client, id))) throw new AppError("NOT_FOUND", "ligne de la bucket list introuvable");
    await archiveItem(client, id, actor);
  });
}

/** Lignes cochées entre deux jours (bornes comprises). */
export async function bucketDoneBetween(db: Queryable, from: string, to: string): Promise<number> {
  return (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM items i
        WHERE ${BUCKET_WHERE} AND i.metadata->>'done' = 'true'
          AND CASE WHEN i.metadata->>'doneOn' ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN (i.metadata->>'doneOn')::date END BETWEEN $1::date AND $2::date`,
      [from, to],
    )
  ).rows[0]!.n;
}

/** Détails des destinations reprises de la Travel Bucket List de Notion, par ligne. */
export async function listBucketDetails(db: Queryable): Promise<Map<string, BucketDetails>> {
  const rows = (
    await db.query<{
      item_id: string;
      status: BucketDetails["status"];
      continents: string[];
      trip_types: string[];
      budget: BucketDetails["budget"];
      seasons: string[];
      durations: string[];
      nights: number | null;
      favorite: boolean;
      booked: boolean;
      planned_time: string | null;
    }>(
      `SELECT d.item_id, d.status, d.continents, d.trip_types, d.budget, d.seasons, d.durations, d.nights, d.favorite, d.booked, d.planned_time
         FROM bucket_details d JOIN items i ON i.id = d.item_id WHERE ${BUCKET_WHERE}`,
    )
  ).rows;
  return new Map(
    rows.map((r) => [
      r.item_id,
      {
        status: r.status,
        continents: r.continents,
        tripTypes: r.trip_types,
        budget: r.budget,
        seasons: r.seasons,
        durations: r.durations,
        nights: r.nights,
        favorite: r.favorite,
        booked: r.booked,
        plannedTime: r.planned_time,
      },
    ]),
  );
}
