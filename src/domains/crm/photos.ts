import { createHash } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { sniffImage, type ImageType } from "../inventory/format";
import { inlinePhoto } from "./vcard";

/**
 * La photo d'une personne (V7, étape 14B). Celle qu'Alex choisit l'emporte ; sinon celle de sa fiche iCloud, quand la
 * vCard la contient. Une photo ne sert jamais à reconnaître quelqu'un et ne part ni vers iCloud, ni vers une IA.
 */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export type Photo = { bytes: Buffer; type: ImageType };

const digestOf = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex").slice(0, 16);
/** L'empreinte est dans l'adresse : le navigateur garde l'image, et une nouvelle photo se voit tout de suite. */
const urlOf = (personId: string, digest: string) => `/api/people/${personId}/photo?v=${digest}`;

async function store(db: Queryable, personId: string, source: "manual" | "icloud", photo: { bytes: Uint8Array; type: ImageType }) {
  await db.query(
    `INSERT INTO crm_person_photos (person_item_id, source, mime, bytes, digest) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (person_item_id, source) DO UPDATE SET mime = excluded.mime, bytes = excluded.bytes, digest = excluded.digest, created_at = now()
       WHERE crm_person_photos.digest <> excluded.digest`,
    [personId, source, photo.type, Buffer.from(photo.bytes), digestOf(photo.bytes)],
  );
}

export const photoInput = z.object({ id: z.uuid(), bytes: z.instanceof(Uint8Array) });

export async function setPhoto(db: Queryable, input: z.input<typeof photoInput>, actor: Actor) {
  const { id, bytes } = photoInput.parse(input);
  const type = sniffImage(bytes);
  if (!type) throw new AppError("INVALID_INPUT", "Choisis une image JPEG, PNG ou WebP.");
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new AppError("TOO_LARGE", "Cette image dépasse 2 Mo.");
  return withTransaction(db, async (client) => {
    const person = await client.query(
      `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND p.merged_into IS NULL AND i.archived_at IS NULL FOR UPDATE OF p`,
      [id],
    );
    if (!person.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    await store(client, id, "manual", { bytes, type });
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "photo", action: "updated" } });
    return { photo: (await photosOf(client, [id])).get(id)! };
  });
}

/** Retire la photo choisie dans SYLAS ; celle d'iCloud, s'il y en a une, reprend sa place. */
export async function removePhoto(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = await client.query("DELETE FROM crm_person_photos WHERE person_item_id = $1 AND source = 'manual'", [id]);
    if (!row.rowCount) throw new AppError("NOT_FOUND", "Aucune photo choisie dans SYLAS pour cette fiche.");
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "photo", action: "removed" } });
    return { photo: (await photosOf(client, [id])).get(id) ?? null };
  });
}

export async function readPhoto(db: Queryable, id: string): Promise<Photo | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = await db.query<{ bytes: Buffer; mime: ImageType }>(
    `SELECT f.bytes, f.mime FROM crm_person_photos f JOIN items i ON i.id = f.person_item_id
      WHERE f.person_item_id = $1 AND i.archived_at IS NULL ORDER BY f.source = 'manual' DESC LIMIT 1`,
    [id],
  );
  return row.rows[0] ? { bytes: row.rows[0].bytes, type: row.rows[0].mime } : null;
}

/** L'adresse de la photo de chaque personne qui en a une. */
export async function photosOf(db: Queryable, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return new Map();
  const rows = await db.query<{ id: string; digest: string }>(
    `SELECT DISTINCT ON (person_item_id) person_item_id AS id, digest FROM crm_person_photos
      WHERE person_item_id = ANY($1::uuid[]) ORDER BY person_item_id, source = 'manual' DESC`,
    [wanted],
  );
  return new Map(rows.rows.map((r) => [r.id, urlOf(r.id, r.digest)]));
}

/** La même chose par adresse mail exacte ; une adresse portée par deux fiches ne montre personne. */
export async function photosByEmail(db: Queryable, emails: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(emails.filter((e): e is string => Boolean(e)).map((e) => e.toLowerCase()))];
  if (!wanted.length) return new Map();
  const owners = await db.query<{ email: string; id: string }>(
    `SELECT e.email, min(e.person_item_id::text) AS id FROM crm_emails e
       JOIN crm_people p ON p.item_id = e.person_item_id AND p.merged_into IS NULL JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
      WHERE e.email = ANY($1::text[]) GROUP BY e.email HAVING count(DISTINCT e.person_item_id) = 1`,
    [wanted],
  );
  const photos = await photosOf(
    db,
    owners.rows.map((o) => o.id),
  );
  return new Map(owners.rows.flatMap((o) => (photos.has(o.id) ? [[o.email, photos.get(o.id)!] as const] : [])));
}

/**
 * La même chose par nom exact (casse et accents ignorés), pour le portrait d'un groupe de Messages, où un auteur n'est
 * qu'un nom. Un nom porté par deux fiches ne montre personne : un homonyme afficherait la mauvaise photo. La clé rendue
 * est le nom tel qu'il a été demandé. Rien n'est relié : c'est une image à l'écran, pas une identité.
 */
export async function photosByName(db: Queryable, names: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(names.map((n) => n?.trim()).filter((n): n is string => Boolean(n)))];
  if (!wanted.length) return new Map();
  const owners = await db.query<{ name: string; id: string }>(
    `SELECT n.name, min(p.item_id::text) AS id FROM unnest($1::text[]) AS n(name)
       JOIN items i ON f_unaccent(lower(i.title)) = f_unaccent(lower(n.name)) AND i.archived_at IS NULL
       JOIN crm_people p ON p.item_id = i.id AND p.merged_into IS NULL
      GROUP BY n.name HAVING count(DISTINCT p.item_id) = 1`,
    [wanted],
  );
  const photos = await photosOf(
    db,
    owners.rows.map((o) => o.id),
  );
  return new Map(owners.rows.flatMap((o) => (photos.has(o.id) ? [[o.name, photos.get(o.id)!] as const] : [])));
}

/** La photo contenue dans une vCard, si elle est lisible : une photo donnée par son adresse n'est pas téléchargée. */
function cardPhoto(vcard: string | null) {
  const bytes = vcard ? inlinePhoto(vcard) : null;
  const type = bytes && bytes.byteLength <= MAX_PHOTO_BYTES ? sniffImage(bytes) : null;
  return bytes && type ? { bytes, type } : null;
}

/**
 * Suit la photo d'iCloud. Une photo héritée d'une fiche fusionnée reste : on ne retire que celle que la carte
 * précédente contenait et que la nouvelle n'a plus.
 */
export async function syncCardPhoto(db: Queryable, personId: string, vcard: string, previous: string | null): Promise<void> {
  const photo = cardPhoto(vcard);
  if (photo) await store(db, personId, "icloud", photo);
  else if (cardPhoto(previous)) await db.query("DELETE FROM crm_person_photos WHERE person_item_id = $1 AND source = 'icloud'", [personId]);
  await db.query("UPDATE crm_people SET photo_read = true WHERE item_id = $1 AND NOT photo_read", [personId]);
}

/** Rattrapage : les vCards gardées avant cette étape sont relues une fois, sans rien envoyer à iCloud. */
export async function readStoredPhotos(db: Queryable, limit = 200): Promise<number> {
  const rows = await db.query<{ item_id: string; vcard: string }>(
    "SELECT item_id, vcard FROM crm_people WHERE NOT photo_read AND vcard IS NOT NULL LIMIT $1",
    [limit],
  );
  for (const row of rows.rows) await syncCardPhoto(db, row.item_id, row.vcard, null);
  return rows.rows.length;
}

/** Pour la fiche : l'adresse affichée, et si elle vient d'un choix d'Alex (lui seul se retire ici). */
export async function photoOf(db: Queryable, id: string): Promise<{ url: string | null; chosen: boolean }> {
  const row = await db.query<{ digest: string; source: string }>(
    "SELECT digest, source FROM crm_person_photos WHERE person_item_id = $1 ORDER BY source = 'manual' DESC LIMIT 1",
    [id],
  );
  const first = row.rows[0];
  return { url: first ? urlOf(id, first.digest) : null, chosen: first?.source === "manual" };
}
