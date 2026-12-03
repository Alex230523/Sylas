import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { createItem } from "../../lib/items/items";
import { listModules } from "../../lib/modules/settings";
import { addDays, isLocalDate, localDate, localTime, startOfLocalDay } from "../../lib/time";
import { listOccurrences } from "../calendar/events";
import { formatDistance, formatDuration } from "../sport/format";
import { listWorkouts } from "../sport/workouts";
import { listCompletedBetween } from "../tasks/tasks";
import { entryTitle } from "./format";
import { habitsOn } from "./habits";

/**
 * Journal du soir (ADR 0029) : une entrée par jour (élément `journal_entry`
 * titré par sa seule date). SYLAS y PHOTOGRAPHIE la journée — rendez-vous,
 * lieux, séances, tâches faites, habitudes — pour qu'elle reste telle qu'elle
 * a été vécue même si l'agenda change ensuite ; Alex écrit et note son humeur.
 *
 * Le texte et la photographie sont chiffrés (contexte propre à l'entrée et au
 * champ) : un dump ne montre qu'une date et une humeur. Rien ne part chez
 * Claude, rien n'apparaît dans une notification.
 */
export type DaySnapshot = {
  events: { time: string | null; title: string; location: string | null }[];
  workouts: { title: string; duration: string | null; distance: string | null }[];
  tasksDone: string[];
  habits: { name: string; done: boolean }[];
  places: string[];
};

export type JournalEntry = {
  id: string;
  day: string;
  mood: number | null;
  text: string | null;
  facts: DaySnapshot | null;
  factsAt: Date | null;
  writtenAt: Date | null;
  updatedAt: Date;
};

export type JournalDay = { id: string; day: string; mood: number | null; written: boolean };

export const JOURNAL_CONTEXT = {
  text: (id: string) => `journal:entry:${id}:text`,
  facts: (id: string) => `journal:entry:${id}:facts`,
} as const;

type Row = {
  item_id: string;
  day: string;
  mood: number | null;
  text_encrypted: string | null;
  facts_encrypted: string | null;
  facts_at: Date | null;
  written_at: Date | null;
  updated_at: Date;
};

export async function getEntry(db: Queryable, keyring: Keyring, day: string): Promise<JournalEntry | null> {
  if (!isLocalDate(day)) return null;
  const row = (
    await db.query<Row>(
      `SELECT e.item_id, e.day::text AS day, e.mood, e.text_encrypted, e.facts_encrypted, e.facts_at, e.written_at, e.updated_at
         FROM journal_entries e JOIN items i ON i.id = e.item_id WHERE e.day = $1 AND i.archived_at IS NULL`,
      [day],
    )
  ).rows[0];
  if (!row) return null;
  return {
    id: row.item_id,
    day: row.day,
    mood: row.mood,
    text: row.text_encrypted ? decryptField(keyring, row.text_encrypted, JOURNAL_CONTEXT.text(row.item_id)) : null,
    facts: row.facts_encrypted
      ? (JSON.parse(decryptField(keyring, row.facts_encrypted, JOURNAL_CONTEXT.facts(row.item_id))) as DaySnapshot)
      : null,
    factsAt: row.facts_at,
    writtenAt: row.written_at,
    updatedAt: row.updated_at,
  };
}

/** Jours d'un intervalle qui ont une entrée (calendrier du journal), sans rien déchiffrer. */
export async function listEntryDays(db: Queryable, from: string, to: string): Promise<JournalDay[]> {
  return (
    await db.query<{ item_id: string; day: string; mood: number | null; written: boolean }>(
      `SELECT e.item_id, e.day::text AS day, e.mood, (e.written_at IS NOT NULL) AS written
         FROM journal_entries e JOIN items i ON i.id = e.item_id
        WHERE e.day BETWEEN $1 AND $2 AND i.archived_at IS NULL ORDER BY e.day DESC`,
      [from, to],
    )
  ).rows.map((r) => ({ id: r.item_id, day: r.day, mood: r.mood, written: r.written }));
}

/** Humeur des `days` derniers jours (petit graphe), sans rien déchiffrer. */
export async function moodSeries(db: Queryable, today: string, days: number): Promise<{ day: string; mood: number | null }[]> {
  const entries = await listEntryDays(db, addDays(today, -(days - 1)), today);
  const byDay = new Map(entries.map((e) => [e.day, e.mood]));
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(today, i - (days - 1));
    return { day, mood: byDay.get(day) ?? null };
  });
}

/**
 * La journée telle que SYLAS la connaît : rendez-vous (sauf annulés), séances
 * faites, tâches faites, habitudes, lieux. Chaque module coupé est simplement
 * absent. Strava n'y entre jamais (politique de l'API Strava).
 */
export async function gatherDay(db: Queryable, day: string): Promise<DaySnapshot> {
  const start = startOfLocalDay(day);
  const end = startOfLocalDay(addDays(day, 1));
  // Une requête après l'autre : `db` est souvent le client d'une transaction, qui n'en mène qu'une à la fois.
  const modules = await listModules(db);
  const on = (id: string) => modules.find((m) => m.id === id)?.enabled ?? false;
  const occurrences = on("agenda") ? await listOccurrences(db, start, end) : [];
  const tasks = on("taches") ? await listCompletedBetween(db, start, end, 10) : [];
  // Les arrivées à la salle pas encore confirmées disent un lieu, pas une séance.
  const sessions = on("sport") ? await listWorkouts(db, { from: day, to: day }) : [];
  const habits = await habitsOn(db, day);
  const workouts = sessions.filter((w) => w.status === "done");
  const events = occurrences
    .filter((o) => o.status !== "cancelled")
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((o) => ({ time: o.allDay ? null : localTime(o.start), title: o.title, location: o.location?.trim() || null }));
  const places = [
    ...new Set(
      [...events.map((e) => e.location), ...sessions.map((w) => w.place)]
        .filter((p): p is string => Boolean(p))
        .map((p) => p.slice(0, 120)),
    ),
  ];
  return {
    events,
    workouts: workouts
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
      .map((w) => ({
        title: w.title,
        duration: w.durationSeconds ? formatDuration(w.durationSeconds) : null,
        distance: w.distanceM ? formatDistance(w.distanceM) : null,
      })),
    tasksDone: tasks,
    habits,
    places,
  };
}

async function ensureEntry(client: PoolClient, day: string, actor: Actor): Promise<string> {
  const existing = (
    await client.query<{ item_id: string }>(
      `SELECT e.item_id FROM journal_entries e JOIN items i ON i.id = e.item_id WHERE e.day = $1 AND i.archived_at IS NULL FOR UPDATE OF e`,
      [day],
    )
  ).rows[0];
  if (existing) return existing.item_id;
  const context = (await client.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id;
  const item = await createItem(
    client,
    { kind: "journal_entry", title: entryTitle(day), contextId: context ?? null, occurredAt: new Date(`${day}T12:00:00Z`) },
    actor,
  );
  // Une entrée archivée garde sa ligne : la remplacer libère le jour.
  await client.query(`DELETE FROM journal_entries WHERE day = $1`, [day]);
  await client.query(`INSERT INTO journal_entries (item_id, day) VALUES ($1, $2)`, [item.id, day]);
  return item.id;
}

async function storeSnapshot(client: PoolClient, keyring: Keyring, id: string, day: string): Promise<void> {
  const snapshot = await gatherDay(client, day);
  await client.query(`UPDATE journal_entries SET facts_encrypted = $2, facts_at = now() WHERE item_id = $1`, [
    id,
    encryptField(keyring, JSON.stringify(snapshot), JOURNAL_CONTEXT.facts(id)),
  ]);
}

/**
 * Photographie la journée (règle « Journal du soir », ou « Mettre à jour la
 * journée »). Crée l'entrée si besoin, même sans texte : la journée est gardée.
 */
export async function captureDay(
  db: Queryable,
  keyring: Keyring,
  day: string,
  actor: Actor,
  options: { automatic?: boolean } = {},
): Promise<string> {
  if (!isLocalDate(day) || day > localDate()) throw new AppError("INVALID_INPUT", "jour invalide");
  return withTransaction(db, async (client) => {
    const id = await ensureEntry(client, day, actor);
    await storeSnapshot(client, keyring, id, day);
    await emitEvent(client, { type: "journal.day_captured", actor, itemId: id, payload: { automatic: options.automatic ?? false } });
    return id;
  });
}

export const entryInputSchema = z.object({
  text: z.string().max(20_000).nullish(),
  mood: z.number().int().min(1).max(5).nullish(),
});

/**
 * Écrit l'entrée d'un jour (texte et/ou humeur). La première fois, la
 * journée est photographiée si elle ne l'était pas encore. Texte vide :
 * effacé. On n'écrit pas l'avenir.
 */
export async function saveEntry(
  db: Queryable,
  keyring: Keyring,
  day: string,
  input: z.input<typeof entryInputSchema>,
  actor: Actor,
): Promise<JournalEntry> {
  if (!isLocalDate(day) || day > localDate()) throw new AppError("INVALID_INPUT", "on n'écrit pas le journal d'un jour à venir");
  const data = entryInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const id = await ensureEntry(client, day, actor);
    const current = (
      await client.query<{ written_at: Date | null; facts_at: Date | null }>(
        `SELECT written_at, facts_at FROM journal_entries WHERE item_id = $1`,
        [id],
      )
    ).rows[0]!;
    const sets: string[] = [];
    const params: unknown[] = [id];
    if (data.text !== undefined) {
      const text = data.text?.trim() ? data.text.replace(/\r\n/g, "\n") : null;
      params.push(text ? encryptField(keyring, text, JOURNAL_CONTEXT.text(id)) : null);
      sets.push(`text_encrypted = $${params.length}`);
    }
    if (data.mood !== undefined) {
      params.push(data.mood ?? null);
      sets.push(`mood = $${params.length}`);
    }
    if (!sets.length) return;
    sets.push(`written_at = coalesce(written_at, now())`);
    await client.query(`UPDATE journal_entries SET ${sets.join(", ")} WHERE item_id = $1`, params);
    if (!current.facts_at) await storeSnapshot(client, keyring, id, day);
    await emitEvent(client, { type: "journal.entry_written", actor, itemId: id, payload: { first: current.written_at === null } });
  });
  return (await getEntry(db, keyring, day))!;
}

/** Une entrée est-elle écrite aujourd'hui ? (rappel du soir, cockpit) */
export async function isWritten(db: Queryable, day: string): Promise<boolean> {
  return Boolean(
    (
      await db.query(
        `SELECT 1 FROM journal_entries e JOIN items i ON i.id = e.item_id WHERE e.day = $1 AND e.written_at IS NOT NULL AND i.archived_at IS NULL`,
        [day],
      )
    ).rowCount,
  );
}
