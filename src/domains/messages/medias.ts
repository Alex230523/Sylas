import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptBytes, decryptField, encryptBytes, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { linksOf, sniffMedia, tabOf, type GalleryTab, type MediaKind } from "./media-format";
import { relayOverview } from "./relay";
import type { EntryMedia } from "./threads";
import { voiceStates } from "./transcripts";

/**
 * Ouvrir une photo, un vocal ou un fichier d'une conversation (V7 MSG2 et MSG9, étape 12A) : à la demande seulement. Alex
 * demande UNE pièce ; la relève du Mac (2.2) la prend dans Beeper et la dépose ici, chiffrée ; elle s'efface après
 * quelques jours et peut se redemander. Aucune galerie n'est copiée d'avance.
 */
export const MEDIA_MAX_BYTES = 20 * 1024 * 1024;
export const MEDIA_KEEP_DAYS = 7;
export const MEDIA_ERRORS = ["indisponible", "refuse", "introuvable", "expire", "trop_lourd", "autre"] as const;
export type MediaError = (typeof MEDIA_ERRORS)[number];

export type MediaFile = {
  id: string;
  index: number;
  status: "pending" | "ready" | "failed";
  error: MediaError | null;
  /** Ce que SYLAS sait afficher ; null : à télécharger. */
  kind: MediaKind | null;
};
type Stored = { author: string | null; text: string; media: EntryMedia[] };
type FileRow = {
  id: string;
  entry_id: string;
  media_index: number;
  status: MediaFile["status"];
  error: MediaError | null;
  mime: string | null;
};

const contextOf = (id: string) => `message-media:${id}`;
const contentOf = (keys: Keyring, id: string, encrypted: string) =>
  JSON.parse(decryptField(keys, encrypted, `message_entries/${id}`)) as Stored;
const toFile = (r: FileRow): MediaFile => ({
  id: r.id,
  index: r.media_index,
  status: r.status,
  error: r.error,
  kind: r.mime ? (r.mime.split("/")[0] as MediaKind) : null,
});

/** Où en sont les pièces de ces messages : demandées, prêtes, en échec. */
export async function mediaFiles(db: Queryable, entryIds: string[]): Promise<Map<string, MediaFile[]>> {
  const out = new Map<string, MediaFile[]>();
  if (!entryIds.length) return out;
  const rows = await db.query<FileRow>(
    `SELECT id, entry_id, media_index, status, error, mime FROM message_media_files WHERE entry_id = ANY($1) ORDER BY media_index`,
    [entryIds],
  );
  for (const r of rows.rows) out.set(r.entry_id, [...(out.get(r.entry_id) ?? []), toFile(r)]);
  return out;
}

export async function mediaFile(db: Queryable, id: string): Promise<MediaFile | null> {
  const row = (
    await db.query<FileRow>(`SELECT id, entry_id, media_index, status, error, mime FROM message_media_files WHERE id = $1`, [id])
  ).rows[0];
  return row ? toFile(row) : null;
}

/** La relève sait-elle apporter un fichier ? Une version plus ancienne ignore ces demandes sans rien dire. */
function relayAdvice(relay: Awaited<ReturnType<typeof relayOverview>>): "ok" | "ancien" | "arrete" {
  const [major, minor] = (relay.report?.version ?? "0.0").split(".").map(Number);
  if (major! < 2 || (major === 2 && minor! < 2)) return "ancien";
  return relay.state === "fresh" ? "ok" : "arrete";
}

export const mediaRequestInput = z.strictObject({ entryId: z.uuid(), index: z.number().int().min(0).max(19) });

export async function requestMedia(db: Queryable, keys: Keyring, input: z.infer<typeof mediaRequestInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const entry = (
      await client.query<{ content: string; deleted: boolean; excluded: boolean; source: string }>(
        `SELECT e.content_encrypted AS content, e.deleted_at IS NOT NULL AS deleted, t.excluded_at IS NOT NULL AS excluded, a.source
           FROM message_entries e JOIN message_threads t ON t.id = e.thread_id JOIN message_accounts a ON a.id = t.account_id
          WHERE e.id = $1`,
        [input.entryId],
      )
    ).rows[0];
    const media = entry && !entry.deleted ? contentOf(keys, input.entryId, entry.content).media[input.index] : undefined;
    if (!entry || !media) throw new AppError("NOT_FOUND", "Cette pièce jointe n'est plus dans la conversation.");
    if (entry.source !== "beeper") throw new AppError("INVALID_INPUT", "Cette messagerie ne donne pas ses fichiers à SYLAS.");
    if (entry.excluded) throw new AppError("INVALID_INPUT", "Cette conversation est exclue : SYLAS n'y prend plus rien.");
    if ((media.size ?? 0) > MEDIA_MAX_BYTES) throw new AppError("TOO_LARGE", "Ce fichier dépasse 20 Mo : ouvre-le dans l'application.");
    // Déjà prête ou déjà demandée : rien de plus. En échec : une nouvelle demande.
    const row = (
      await client.query<FileRow>(
        `INSERT INTO message_media_files (entry_id, media_index) VALUES ($1, $2)
         ON CONFLICT (entry_id, media_index) DO UPDATE SET
           status = CASE WHEN message_media_files.status = 'failed' THEN 'pending' ELSE message_media_files.status END,
           requested_at = CASE WHEN message_media_files.status = 'failed' THEN now() ELSE message_media_files.requested_at END,
           error = NULL
         RETURNING id, entry_id, media_index, status, error, mime`,
        [input.entryId, input.index],
      )
    ).rows[0]!;
    if (row.status === "pending")
      await emitEvent(client, { type: "messages.media_changed", actor, payload: { status: "pending", files: 1 } });
    return { file: toFile(row), relay: relayAdvice(await relayOverview(client)) };
  });
}

export type PendingMedia = { id: string; platform: string; chat: string; sortKey: string; sentAt: string; index: number };

/** Ce que la relève doit aller chercher : où, jamais quoi. */
export async function pendingMedia(db: Queryable, keys: Keyring): Promise<PendingMedia[]> {
  const rows = (
    await db.query<{
      id: string;
      thread_id: string;
      platform: string;
      native: string;
      sort_key: string;
      sent_at: Date;
      media_index: number;
    }>(
      `SELECT f.id, e.thread_id, a.platform, t.native_ref_encrypted AS native, e.sort_key, e.sent_at, f.media_index
         FROM message_media_files f JOIN message_entries e ON e.id = f.entry_id JOIN message_threads t ON t.id = e.thread_id
         JOIN message_accounts a ON a.id = t.account_id
        WHERE f.status = 'pending' AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND a.source = 'beeper' AND t.native_ref_encrypted IS NOT NULL
        ORDER BY f.requested_at LIMIT 5`,
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    chat: decryptField(keys, r.native, `message_threads/${r.thread_id}/native`),
    sortKey: r.sort_key,
    sentAt: r.sent_at.toISOString(),
    index: r.media_index,
  }));
}

/** Le fichier déposé par la relève : seulement pour une demande encore ouverte. */
export async function storeMedia(db: Queryable, keys: Keyring, input: { id: string; bytes: Buffer }, actor: Actor) {
  if (!input.bytes.length || input.bytes.length > MEDIA_MAX_BYTES) throw new AppError("TOO_LARGE", "Fichier vide ou de plus de 20 Mo.");
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ entry_id: string; media_index: number; content: string }>(
        `SELECT f.entry_id, f.media_index, e.content_encrypted AS content
           FROM message_media_files f JOIN message_entries e ON e.id = f.entry_id JOIN message_threads t ON t.id = e.thread_id
          WHERE f.id = $1 AND f.status = 'pending' AND e.deleted_at IS NULL AND t.excluded_at IS NULL FOR UPDATE OF f`,
        [input.id],
      )
    ).rows[0];
    if (!row) return { stored: false };
    const declared = contentOf(keys, row.entry_id, row.content).media[row.media_index]?.type ?? "other";
    await client.query(
      `UPDATE message_media_files SET status = 'ready', error = NULL, mime = $2, size = $3, content = $4, received_at = now() WHERE id = $1`,
      [input.id, sniffMedia(input.bytes, declared)?.mime ?? null, input.bytes.length, encryptBytes(keys, input.bytes, contextOf(input.id))],
    );
    await emitEvent(client, { type: "messages.media_changed", actor, payload: { status: "ready", files: 1 } });
    return { stored: true };
  });
}

export const mediaResultsInput = z.strictObject({
  results: z.array(z.strictObject({ id: z.uuid(), error: z.enum(MEDIA_ERRORS) })).max(20),
});

export async function recordMediaFailures(db: Queryable, input: z.infer<typeof mediaResultsInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    let failed = 0;
    for (const r of input.results)
      failed +=
        (
          await client.query(`UPDATE message_media_files SET status = 'failed', error = $2 WHERE id = $1 AND status = 'pending'`, [
            r.id,
            r.error,
          ])
        ).rowCount ?? 0;
    if (failed) await emitEvent(client, { type: "messages.media_changed", actor, payload: { status: "failed", files: failed } });
    return { failed };
  });
}

export async function readMedia(db: Queryable, keys: Keyring, id: string) {
  const row = (
    await db.query<{ content: Buffer; mime: string | null; entry_id: string; media_index: number; body: string }>(
      `SELECT f.content, f.mime, f.entry_id, f.media_index, e.content_encrypted AS body
         FROM message_media_files f JOIN message_entries e ON e.id = f.entry_id WHERE f.id = $1 AND f.status = 'ready' AND e.deleted_at IS NULL`,
      [id],
    )
  ).rows[0];
  if (!row) return null;
  return {
    bytes: decryptBytes(keys, row.content, contextOf(id)),
    mime: row.mime,
    name: contentOf(keys, row.entry_id, row.body).media[row.media_index]?.name ?? null,
  };
}

/** Le ménage du worker : les fichiers gardés assez longtemps, et les demandes restées sans réponse. */
export async function purgeMedia(db: Queryable): Promise<number> {
  const result = await db.query(
    `DELETE FROM message_media_files WHERE coalesce(received_at, requested_at) < now() - make_interval(days => $1)
        OR (status <> 'ready' AND requested_at < now() - interval '2 days')`,
    [MEDIA_KEEP_DAYS],
  );
  return result.rowCount ?? 0;
}

// ── Galerie d'une conversation ──────────────────────────────────────────

export const galleryQuery = z.object({
  tab: z.enum(["photos", "videos", "documents", "liens", "vocaux"]).default("photos"),
  /** Dans le nom du fichier, le texte qui l'accompagne, l'adresse du lien ou la transcription d'un vocal. */
  q: z.string().trim().max(100).default(""),
  author: z.string().max(200).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  before: z.object({ sortKey: z.string().max(120), id: z.uuid() }).optional(),
});

export type GalleryItem = {
  key: string;
  entryId: string;
  index: number;
  author: string | null;
  outgoing: boolean;
  sentAt: Date;
  media: EntryMedia | null;
  url: string | null;
  file: MediaFile | null;
};
export type Gallery = { items: GalleryItem[]; authors: string[]; next: { sortKey: string; id: string } | null; scannedTo: Date | null };

const PAGE = 40;
const SCAN = 500;
const MAX_SCANS = 8;
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Les pièces et les liens d'une conversation, du plus récent au plus ancien. Les textes sont chiffrés : on lit par
 * tranches, bornées ; `next` dit qu'il reste des messages plus anciens à regarder, même quand cette page est vide.
 */
export async function threadGallery(db: Queryable, keys: Keyring, threadId: string, input: z.input<typeof galleryQuery>): Promise<Gallery> {
  const q = galleryQuery.parse(input);
  const needle = plain(q.q);
  const items: GalleryItem[] = [];
  const authors = new Set<string>();
  let cursor = q.before ?? null;
  let scannedTo: Date | null = null;
  let more = true;
  for (let scan = 0; scan < MAX_SCANS && more && items.length < PAGE; scan++) {
    const rows = (
      await db.query<{ id: string; direction: "in" | "out"; content: string; sent_at: Date; sort_key: string }>(
        `SELECT id, direction, content_encrypted AS content, sent_at, sort_key FROM message_entries
          WHERE thread_id = $1 AND deleted_at IS NULL AND ${q.tab === "liens" ? "text_length > 7" : "kind = 'media'"}
            AND ($2::text IS NULL OR (sort_key, id) < ($2, $3::uuid))
            AND ($4::date IS NULL OR sent_at >= ($4::date)::timestamp AT TIME ZONE 'Europe/Brussels')
            AND ($5::date IS NULL OR sent_at < ($5::date + 1)::timestamp AT TIME ZONE 'Europe/Brussels')
          ORDER BY sort_key DESC, id DESC LIMIT ${SCAN}`,
        [threadId, cursor?.sortKey ?? null, cursor?.id ?? null, q.from ?? null, q.to ?? null],
      )
    ).rows;
    more = rows.length === SCAN;
    const heard =
      needle && q.tab === "vocaux"
        ? await voiceStates(
            db,
            keys,
            rows.map((r) => r.id),
            false,
          )
        : null;
    for (const row of rows) {
      const content = contentOf(keys, row.id, row.content);
      const said = (index: number) =>
        heard
          ?.get(row.id)
          ?.find((v) => v.index === index)
          ?.passages.map((p) => p.text)
          .join(" ") ?? "";
      if (content.author && row.direction === "in") authors.add(content.author);
      cursor = { sortKey: row.sort_key, id: row.id };
      scannedTo = row.sent_at;
      if (q.author !== undefined && (row.direction === "out" ? "" : (content.author ?? "?")) !== q.author) continue;
      const base = { entryId: row.id, author: content.author, outgoing: row.direction === "out", sentAt: row.sent_at, file: null };
      const matches = (s: string) => !needle || plain(`${s} ${content.text}`).includes(needle);
      if (q.tab === "liens")
        linksOf(content.text).forEach((url, index) => {
          if (matches(url)) items.push({ ...base, key: `${row.id}-l${index}`, index, media: null, url });
        });
      else
        content.media.forEach((media, index) => {
          if (tabOf(media) === (q.tab as GalleryTab) && matches(`${media.name ?? ""} ${said(index)}`))
            items.push({ ...base, key: `${row.id}-${index}`, index, media, url: null });
        });
      // Un message entier à la fois : la page suivante reprend juste après, sans trou ni doublon.
      if (items.length >= PAGE) {
        more = more || row !== rows.at(-1);
        break;
      }
    }
  }
  const files = await mediaFiles(db, [...new Set(items.filter((i) => i.media).map((i) => i.entryId))]);
  for (const item of items) item.file = files.get(item.entryId)?.find((f) => f.index === item.index) ?? null;
  return { items, authors: [...authors].sort((a, b) => a.localeCompare(b, "fr")), next: more ? cursor : null, scannedTo };
}
