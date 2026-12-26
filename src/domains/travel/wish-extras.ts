import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { linkItems } from "../../lib/items/links";
import { isLocalDate, localDate } from "../../lib/time";
import { createTaskLinkedTo, isClosed } from "../tasks/tasks";
import { personalContextId } from "./places";

/**
 * Atlas : les liens et les compagnons d'un souhait de voyage.
 *
 * - Un LIEN est une adresse http ou https qu'Alex garde pour ce projet. SYLAS
 *   ne l'ouvre jamais lui-même : pas d'aperçu, pas de titre récupéré, aucune
 *   requête. Il s'affiche comme un lien à cliquer, rien de plus.
 * - Un COMPAGNON est une personne du carnet avec qui Alex voudrait y aller,
 *   notée par lui seulement. Module Contacts éteint : rien n'est lu. Quand le
 *   souhait devient un voyage, les compagnons deviennent ses accompagnants
 *   (`wishes.ts`, `planWish`).
 *
 * - Une TÂCHE est une vraie tâche du module Tâches, reliée au lieu souhaité
 *   (lien « Prépare »). Elle se coche et se modifie dans Tâches ; ici on la
 *   crée et on la liste. Module Tâches éteint : rien n'est lu. Quand le
 *   souhait devient un voyage, ses tâches encore ouvertes préparent aussi le
 *   voyage : elles apparaissent dans sa checklist.
 *
 * Les événements disent qu'une liste a bougé, jamais l'adresse ni la personne.
 */
export const MAX_WISH_LINKS = 20;
export const MAX_WISH_COMPANIONS = 20;
/** Tâches encore ouvertes sur un même souhait. */
export const MAX_WISH_TASKS = 30;

/** http ou https seulement, sans identifiants dans l'adresse : jamais `javascript:`, `data:` ni un mot de passe gardé en clair. */
const url = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return (parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  }, "une adresse http ou https est attendue (sans identifiants)");

export const wishLinkSchema = z.object({
  url,
  label: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
});
export const wishCompanionSchema = z.object({ personId: z.uuid() });

export type WishLink = { id: string; url: string; label: string | null; host: string };
export type WishCompanion = { personId: string; name: string };
export type WishExtras = { links: WishLink[]; /** null : module Contacts éteint, rien n'est lu. */ companions: WishCompanion[] | null };

/** Le souhait doit exister : un lieu « souhait » sans détail en reçoit un vide, tout autre lieu est refusé. */
async function ensureWish(db: Queryable, placeId: string): Promise<void> {
  const place = (
    await db.query<{ presence: string | null; has_wish: boolean }>(
      `SELECT p.presence, EXISTS (SELECT 1 FROM travel_wishes w WHERE w.place_id = p.item_id) AS has_wish
         FROM places p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF p`,
      [placeId],
    )
  ).rows[0];
  if (!place) throw new AppError("NOT_FOUND", "lieu introuvable");
  if (place.has_wish) return;
  if (place.presence !== "wishlist") throw new AppError("INVALID_INPUT", "Ce lieu n'est pas dans tes souhaits.");
  await db.query(`INSERT INTO travel_wishes (place_id, wished_on) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [placeId, localDate()]);
}

const host = (address: string) => {
  try {
    return new URL(address).host;
  } catch {
    return "";
  }
};

export async function wishExtras(db: Queryable, placeId: string): Promise<WishExtras> {
  if (!z.uuid().safeParse(placeId).success) return { links: [], companions: [] };
  const links = (
    await db.query<{ id: string; url: string; label: string | null }>(
      `SELECT id::text, url, label FROM travel_wish_links WHERE place_id = $1 ORDER BY created_at, id`,
      [placeId],
    )
  ).rows.map((l) => ({ ...l, host: host(l.url) }));
  if (!(await isModuleEnabled(db, "crm"))) return { links, companions: null };
  const companions = (
    await db.query<{ person_id: string; name: string }>(
      `SELECT c.person_id::text, i.title AS name FROM travel_wish_companions c
         JOIN crm_people p ON p.item_id = c.person_id JOIN items i ON i.id = p.item_id
        WHERE c.place_id = $1 AND i.archived_at IS NULL AND p.merged_into IS NULL
        ORDER BY i.title, c.person_id`,
      [placeId],
    )
  ).rows.map((c) => ({ personId: c.person_id, name: c.name }));
  return { links, companions };
}

/** Les noms des compagnons de tous les souhaits, pour le tableau de comparaison. `null` : module Contacts éteint. */
export async function wishCompanionNames(db: Queryable): Promise<Record<string, string[]> | null> {
  if (!(await isModuleEnabled(db, "crm"))) return null;
  const rows = await db.query<{ place_id: string; name: string }>(
    `SELECT c.place_id::text, i.title AS name FROM travel_wish_companions c
       JOIN crm_people p ON p.item_id = c.person_id JOIN items i ON i.id = p.item_id
      WHERE i.archived_at IS NULL AND p.merged_into IS NULL ORDER BY i.title, c.person_id`,
  );
  const out: Record<string, string[]> = {};
  for (const r of rows.rows) (out[r.place_id] ??= []).push(r.name);
  return out;
}

export async function addWishLink(db: Queryable, placeId: string, input: z.input<typeof wishLinkSchema>, actor: Actor): Promise<string> {
  const data = wishLinkSchema.parse(input);
  return withTransaction(db, async (client) => {
    await ensureWish(client, placeId);
    const count = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM travel_wish_links WHERE place_id = $1`, [placeId]))
      .rows[0]!.n;
    if (count >= MAX_WISH_LINKS) throw new AppError("INVALID_INPUT", `Un souhait garde ${MAX_WISH_LINKS} liens au plus.`);
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO travel_wish_links (place_id, url, label) VALUES ($1, $2, $3) ON CONFLICT (place_id, url) DO NOTHING RETURNING id::text`,
      [placeId, data.url, data.label],
    );
    const id = inserted.rows[0]?.id;
    if (!id) throw new AppError("CONFLICT", "ce lien est déjà gardé pour ce souhait");
    await emitEvent(client, { type: "travel.wish_extras_changed", actor, itemId: placeId, payload: { list: "links", action: "added" } });
    return id;
  });
}

export async function removeWishLink(db: Queryable, placeId: string, linkId: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(linkId).success) throw new AppError("NOT_FOUND", "lien introuvable");
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM travel_wish_links WHERE id = $1 AND place_id = $2`, [linkId, placeId]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "lien introuvable");
    await emitEvent(client, { type: "travel.wish_extras_changed", actor, itemId: placeId, payload: { list: "links", action: "removed" } });
  });
}

export async function addWishCompanion(
  db: Queryable,
  placeId: string,
  input: z.input<typeof wishCompanionSchema>,
  actor: Actor,
): Promise<void> {
  const data = wishCompanionSchema.parse(input);
  await withTransaction(db, async (client) => {
    if (!(await isModuleEnabled(client, "crm"))) throw new AppError("INVALID_INPUT", "Le module Contacts est éteint.");
    await ensureWish(client, placeId);
    const person = await client.query(
      `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL AND p.merged_into IS NULL`,
      [data.personId],
    );
    if (!person.rowCount) throw new AppError("NOT_FOUND", "personne introuvable");
    const count = (
      await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM travel_wish_companions WHERE place_id = $1`, [placeId])
    ).rows[0]!.n;
    if (count >= MAX_WISH_COMPANIONS) throw new AppError("INVALID_INPUT", `Un souhait garde ${MAX_WISH_COMPANIONS} compagnons au plus.`);
    const inserted = await client.query(
      `INSERT INTO travel_wish_companions (place_id, person_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING person_id`,
      [placeId, data.personId],
    );
    if (!inserted.rowCount) throw new AppError("CONFLICT", "cette personne est déjà notée pour ce souhait");
    await emitEvent(client, {
      type: "travel.wish_extras_changed",
      actor,
      itemId: placeId,
      payload: { list: "companions", action: "added" },
    });
  });
}

export async function removeWishCompanion(db: Queryable, placeId: string, personId: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(personId).success) throw new AppError("NOT_FOUND", "compagnon introuvable");
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM travel_wish_companions WHERE place_id = $1 AND person_id = $2`, [placeId, personId]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "compagnon introuvable");
    await emitEvent(client, {
      type: "travel.wish_extras_changed",
      actor,
      itemId: placeId,
      payload: { list: "companions", action: "removed" },
    });
  });
}

// ── Tâches ─────────────────────────────────────────────────────────────

export const wishTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  dueOn: z
    .string()
    .refine(isLocalDate, "date invalide")
    .nullish()
    .transform((v) => v || null),
});
export type WishTask = { id: string; title: string; dueOn: string | null; done: boolean };

/** Les tâches qui préparent ce souhait : ouvertes d'abord, par échéance. `null` : module Tâches éteint, rien n'est lu. */
export async function wishTasks(db: Queryable, placeId: string): Promise<WishTask[] | null> {
  if (!(await isModuleEnabled(db, "taches"))) return null;
  const rows = await db.query<{ id: string; title: string; due_on: string | null; status: string }>(
    `SELECT i.id::text, i.title, t.due_on::text, t.status
       FROM item_links l
       JOIN items i ON i.id = l.from_item_id AND i.kind = 'task' AND i.archived_at IS NULL
       JOIN tasks t ON t.item_id = i.id
      WHERE l.to_item_id = $1 AND l.relation = 'prepares'
      ORDER BY i.created_at, i.id`,
    [placeId],
  );
  return rows.rows
    .map((r) => ({ id: r.id, title: r.title, dueOn: r.due_on, done: isClosed(r.status) }))
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"));
}

/** Crée une tâche (contexte personnel) qui prépare ce souhait. Elle vit ensuite dans Tâches. */
export async function addWishTask(db: Queryable, placeId: string, input: z.input<typeof wishTaskSchema>, actor: Actor): Promise<string> {
  const data = wishTaskSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (!(await isModuleEnabled(client, "taches"))) throw new AppError("INVALID_INPUT", "Le module Tâches est éteint.");
    await ensureWish(client, placeId);
    const open = ((await wishTasks(client, placeId)) ?? []).filter((t) => !t.done).length;
    if (open >= MAX_WISH_TASKS) throw new AppError("INVALID_INPUT", `Pas plus de ${MAX_WISH_TASKS} tâches ouvertes par souhait.`);
    const task = await createTaskLinkedTo(
      client,
      { title: data.title, contextId: await personalContextId(client), dueOn: data.dueOn },
      { itemId: placeId, relation: "prepares" },
      actor,
    );
    return task.id;
  });
}

/** Le souhait devient un voyage : ses tâches encore ouvertes préparent aussi le voyage (elles restent reliées au lieu). */
export async function carryWishTasks(db: Queryable, placeId: string, tripId: string, actor: Actor): Promise<number> {
  const open = ((await wishTasks(db, placeId)) ?? []).filter((t) => !t.done);
  for (const task of open) await linkItems(db, { fromItemId: task.id, toItemId: tripId, relation: "prepares" }, actor);
  return open.length;
}
