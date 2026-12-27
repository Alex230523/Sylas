import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem } from "../../lib/items/items";
import { normName } from "./names";
import type { PlacePresence } from "./places";

/**
 * Atlas, lot 15 : fusionner deux fiches du même lieu (une épingle importée deux
 * fois, un lieu saisi puis retrouvé dans les photos).
 *
 * Une fiche est GARDÉE, l'autre est ABSORBÉE : ses étapes de voyage, ses
 * billets et ses mentions passent sur la fiche gardée, ses jours de visite
 * élargissent les siens, puis elle est retirée. L'aperçu (`mergePreview`) dit
 * tout cela avant d'écrire, avec les mêmes calculs que la fusion.
 *
 * Ce que la fiche gardée dit déjà n'est jamais remplacé : la fiche absorbée ne
 * remplit que les cases vides (pays, ville, région, position, note, souhait).
 *
 * Les repères d'import de la fiche absorbée restent sur elle : un réimport du
 * même export la reconnaît comme « retirée par Alex » et ne la recrée pas.
 */
type Side = {
  id: string;
  name: string;
  city: string | null;
  region: string | null;
  country_code: string | null;
  latitude: number | null;
  longitude: number | null;
  first_visited_on: string | null;
  last_visited_on: string | null;
  presence: PlacePresence | null;
  favorite: boolean;
  rating: number | null;
};

export type MergePreview = {
  keep: { id: string; name: string };
  other: { id: string; name: string };
  /** Ce qui passe de la fiche absorbée à la fiche gardée. */
  stops: number;
  tickets: number;
  mentions: number;
  /** Tâches qui préparent la fiche absorbée (ses tâches de souhait) : elles suivent toujours, ce sont de vraies tâches. */
  tasks: number;
  /** Documents reliés à la fiche absorbée (lien « Lié à ») : ils suivent toujours. */
  documents: number;
  /** Cases vides de la fiche gardée que l'autre remplit, par leur nom en français. */
  filled: string[];
  /** Cases où les deux fiches disent autre chose : celle de la fiche gardée reste. */
  kept: string[];
  firstVisitedOn: string | null;
  lastVisitedOn: string | null;
  presence: PlacePresence | null;
  /** Détail de souhait : repris de la fiche absorbée, gardé tel quel, ou aucun. */
  wish: "moved" | "kept" | "none";
  /** Les deux fiches ne sont pas dans le même pays : sans doute pas le même lieu. */
  otherCountry: boolean;
};

const mergeIds = z.object({ keepId: z.uuid(), otherId: z.uuid() }).refine((v) => v.keepId !== v.otherId, {
  message: "un lieu ne se fusionne pas avec lui-même",
  path: ["otherId"],
});
export const mergeInputSchema = z.object({ otherId: z.uuid() });

async function side(db: Queryable, id: string, lock: boolean): Promise<Side> {
  const row = (
    await db.query<Side>(
      `SELECT p.item_id::text AS id, i.title AS name, p.city, p.region, p.country_code, p.latitude, p.longitude,
              p.first_visited_on::text, p.last_visited_on::text, p.presence, p.favorite, p.rating
         FROM places p JOIN items i ON i.id = p.item_id
        WHERE p.item_id = $1 AND i.archived_at IS NULL ${lock ? "FOR UPDATE OF p" : ""}`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "lieu introuvable");
  return row;
}

/** Sans visite datée : « j'y suis allé » l'emporte sur « souhait », qui l'emporte sur « à confirmer ». */
const PRESENCE_RANK: Record<PlacePresence, number> = { confirmed: 3, wishlist: 2, to_confirm: 1 };
const strongest = (a: PlacePresence | null, b: PlacePresence | null) => (!a ? b : !b ? a : PRESENCE_RANK[a] >= PRESENCE_RANK[b] ? a : b);
const least = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const greatest = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

function plan(keep: Side, other: Side) {
  const filled: string[] = [];
  const kept: string[] = [];
  const pick = <T>(label: string, mine: T | null, theirs: T | null, same = (a: T, b: T) => a === b): T | null => {
    if (mine === null && theirs !== null) filled.push(label);
    else if (mine !== null && theirs !== null && !same(mine, theirs)) kept.push(label);
    return mine ?? theirs;
  };
  const text = (a: string, b: string) => normName(a) === normName(b);
  const next = {
    countryCode: pick("pays", keep.country_code, other.country_code),
    city: pick("ville", keep.city, other.city, text),
    region: pick("région", keep.region, other.region, text),
    rating: pick("note", keep.rating, other.rating),
    latitude: keep.latitude,
    longitude: keep.longitude,
    firstVisitedOn: least(keep.first_visited_on, other.first_visited_on),
    lastVisitedOn: greatest(keep.last_visited_on, other.last_visited_on),
    presence: strongest(keep.presence, other.presence),
    favorite: keep.favorite || other.favorite,
  };
  // La position va par paire : on ne mélange jamais la latitude d'une fiche et la longitude de l'autre.
  if (keep.latitude === null && other.latitude !== null) {
    filled.push("position");
    next.latitude = other.latitude;
    next.longitude = other.longitude;
  }
  if (!text(keep.name, other.name)) kept.push("nom");
  return { next, filled, kept };
}

async function counts(db: Queryable, keepId: string, otherId: string) {
  const row = (
    await db.query<{
      stops: number;
      tickets: number;
      mentions: number;
      tasks: number;
      documents: number;
      keep_wish: boolean;
      other_wish: boolean;
    }>(
      `SELECT (SELECT count(*)::int FROM trip_stops s JOIN items ti ON ti.id = s.trip_id WHERE s.place_id = $2 AND ti.archived_at IS NULL) AS stops,
              (SELECT count(*)::int FROM tickets t JOIN items i ON i.id = t.item_id WHERE t.place_id = $2 AND i.archived_at IS NULL) AS tickets,
              (SELECT count(*)::int FROM item_links l JOIN items f ON f.id = l.from_item_id
                WHERE l.to_item_id = $2 AND l.relation = 'mentions' AND f.archived_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM item_links k WHERE k.from_item_id = l.from_item_id AND k.to_item_id = $1 AND k.relation = 'mentions')) AS mentions,
              (SELECT count(*)::int FROM item_links l JOIN items f ON f.id = l.from_item_id
                WHERE l.to_item_id = $2 AND l.relation = 'prepares' AND f.kind = 'task' AND f.archived_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM item_links k WHERE k.from_item_id = l.from_item_id AND k.to_item_id = $1 AND k.relation = 'prepares')) AS tasks,
              (SELECT count(*)::int FROM item_links l
                 JOIN items f ON f.id = CASE WHEN l.from_item_id = $2 THEN l.to_item_id ELSE l.from_item_id END
                WHERE l.relation = 'related' AND (l.from_item_id = $2 OR l.to_item_id = $2) AND f.kind = 'document' AND f.archived_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM item_links k WHERE k.relation = 'related'
                                   AND ((k.from_item_id = f.id AND k.to_item_id = $1) OR (k.to_item_id = f.id AND k.from_item_id = $1)))) AS documents,
              EXISTS (SELECT 1 FROM travel_wishes WHERE place_id = $1) AS keep_wish,
              EXISTS (SELECT 1 FROM travel_wishes WHERE place_id = $2) AS other_wish`,
      [keepId, otherId],
    )
  ).rows[0]!;
  return row;
}

async function build(db: Queryable, keepId: string, otherId: string, lock: boolean) {
  const ids = mergeIds.parse({ keepId, otherId });
  // Toujours dans le même ordre, pour que deux fusions croisées ne s'attendent pas l'une l'autre.
  const [first, second] = [ids.keepId, ids.otherId].sort();
  const a = await side(db, first!, lock);
  const b = await side(db, second!, lock);
  const keep = a.id === ids.keepId ? a : b;
  const other = a.id === ids.keepId ? b : a;
  const { next, filled, kept } = plan(keep, other);
  const c = await counts(db, keep.id, other.id);
  const wish: MergePreview["wish"] = c.other_wish && !c.keep_wish ? "moved" : c.keep_wish ? "kept" : "none";
  if (wish === "moved") filled.push("détail du souhait");
  const preview: MergePreview = {
    keep: { id: keep.id, name: keep.name },
    other: { id: other.id, name: other.name },
    stops: c.stops,
    tickets: c.tickets,
    mentions: c.mentions,
    tasks: c.tasks,
    documents: c.documents,
    filled,
    kept,
    firstVisitedOn: next.firstVisitedOn,
    lastVisitedOn: next.lastVisitedOn,
    presence: next.firstVisitedOn ? keep.presence : next.presence,
    wish,
    otherCountry: Boolean(keep.country_code && other.country_code && keep.country_code !== other.country_code),
  };
  return { preview, next };
}

/** Ce que la fusion ferait, sans rien écrire. */
export async function mergePreview(db: Queryable, keepId: string, otherId: string): Promise<MergePreview | null> {
  if (!mergeIds.safeParse({ keepId, otherId }).success) return null;
  try {
    return (await build(db, keepId, otherId, false)).preview;
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

/** Fusionne : la fiche `otherId` est absorbée par `keepId`, puis retirée. Ne se défait pas d'un geste. */
export async function mergePlaces(db: Queryable, keepId: string, otherId: string, actor: Actor): Promise<MergePreview> {
  return withTransaction(db, async (client) => {
    const { preview, next } = await build(client, keepId, otherId, true);
    const keep = preview.keep.id;
    const other = preview.other.id;
    await client.query(`UPDATE trip_stops SET place_id = $1 WHERE place_id = $2`, [keep, other]);
    await client.query(`UPDATE tickets SET place_id = $1 WHERE place_id = $2`, [keep, other]);
    // Une mention déjà portée par la fiche gardée ne se double pas : celle de l'autre fiche part avec elle.
    await client.query(
      `UPDATE item_links l SET to_item_id = $1
        WHERE l.to_item_id = $2 AND l.relation = 'mentions'
          AND NOT EXISTS (SELECT 1 FROM item_links k WHERE k.from_item_id = l.from_item_id AND k.to_item_id = $1 AND k.relation = 'mentions')`,
      [keep, other],
    );
    // Les tâches qui préparaient la fiche absorbée préparent la fiche gardée, que son souhait soit repris ou non.
    await client.query(
      `UPDATE item_links l SET to_item_id = $1
         FROM items f
        WHERE f.id = l.from_item_id AND f.kind = 'task' AND l.to_item_id = $2 AND l.relation = 'prepares'
          AND NOT EXISTS (SELECT 1 FROM item_links k WHERE k.from_item_id = l.from_item_id AND k.to_item_id = $1 AND k.relation = 'prepares')`,
      [keep, other],
    );
    // Les documents reliés à la fiche absorbée le sont à la fiche gardée. « Lié à » se range dans un ordre fixe
    // (le plus petit identifiant d'abord) : on recrée le lien dans cet ordre, puis on retire l'ancien.
    await client.query(
      `WITH old AS (
         DELETE FROM item_links l USING items f
          WHERE l.relation = 'related' AND (l.from_item_id = $2 OR l.to_item_id = $2)
            AND f.id = CASE WHEN l.from_item_id = $2 THEN l.to_item_id ELSE l.from_item_id END AND f.kind = 'document'
          RETURNING f.id AS document_id, l.note
       )
       INSERT INTO item_links (from_item_id, to_item_id, relation, note, created_by)
       SELECT LEAST(document_id, $1::uuid), GREATEST(document_id, $1::uuid), 'related', note, $3 FROM old
       ON CONFLICT (from_item_id, to_item_id, relation) DO NOTHING`,
      [keep, other, actor],
    );
    if (preview.wish === "moved") await client.query(`UPDATE travel_wishes SET place_id = $1 WHERE place_id = $2`, [keep, other]);
    else await client.query(`DELETE FROM travel_wishes WHERE place_id = $1`, [other]);
    await client.query(
      `UPDATE places SET country_code = $2, city = $3, region = $4, latitude = $5, longitude = $6, rating = $7, favorite = $8,
                         first_visited_on = $9::date, last_visited_on = $10::date, presence = $11
        WHERE item_id = $1`,
      [
        keep,
        next.countryCode,
        next.city,
        next.region,
        next.latitude,
        next.longitude,
        next.rating,
        next.favorite,
        next.firstVisitedOn,
        next.lastVisitedOn,
        preview.presence,
      ],
    );
    await archiveItem(client, other, actor);
    await audit(client, { actor, action: "travel.place_merged", target: keep, details: { absorbed: other } });
    await emitEvent(client, {
      type: "travel.place_merged",
      actor,
      itemId: keep,
      payload: { stops: preview.stops, tickets: preview.tickets, mentions: preview.mentions },
    });
    return preview;
  });
}

export type MergeCandidate = { id: string; name: string; reason: "same_spot" | "near" | "same_name"; km: number | null };

/**
 * Les fiches qui pourraient être le même lieu : au même endroit, à moins de 2 km, ou du même nom
 * dans le même pays (ou sans pays). Une proposition, jamais une fusion : Alex choisit et lit l'aperçu.
 */
export function mergeCandidates(
  place: { id: string; name: string; countryCode: string | null },
  superposed: readonly { id: string; name: string }[],
  nearby: readonly { id: string; name: string; km: number }[],
  all: readonly { id: string; name: string; countryCode: string | null }[],
): MergeCandidate[] {
  const out = new Map<string, MergeCandidate>();
  for (const s of superposed) out.set(s.id, { id: s.id, name: s.name, reason: "same_spot", km: 0 });
  for (const n of nearby) if (n.km <= 2 && !out.has(n.id)) out.set(n.id, { id: n.id, name: n.name, reason: "near", km: n.km });
  const name = normName(place.name);
  for (const p of all)
    if (
      p.id !== place.id &&
      !out.has(p.id) &&
      normName(p.name) === name &&
      (!p.countryCode || !place.countryCode || p.countryCode === place.countryCode)
    )
      out.set(p.id, { id: p.id, name: p.name, reason: "same_name", km: null });
  return [...out.values()];
}
