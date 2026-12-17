import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { docMentions, docText, emptyDoc, excerpt, noteDocSchema, parseNoteDoc, wordCount, type NoteDoc } from "./doc";
import { BUILTIN_TEMPLATES, isBuiltinTemplate } from "./format";

/**
 * Notes (lot 7, ADR 0032) : un élément `note` + sa fiche `notes`.
 *
 * À chaque enregistrement, dans la même transaction :
 * - le document est revalidé (doc.ts), son texte brut recalculé (recherche,
 *   résumé de l'élément, empreintes) ;
 * - les [[liens]] deviennent des liens `mentions` note → élément ; ceux qui
 *   ont disparu du texte sont retirés (les liens posés à la main restent) ;
 * - l'événement `note.saved` dit combien de mots et de liens, jamais le texte.
 */
export type NoteSource = "sylas" | "notion" | "memo";

export type NoteSummary = {
  id: string;
  title: string;
  excerpt: string | null;
  category: string | null;
  pinned: boolean;
  isTemplate: boolean;
  source: NoteSource;
  words: number;
  eventId: string | null;
  contextId: string | null;
  /** La casquette ou le projet de la note (Tigerstorm, Prêt…), pour la classer et la retrouver dans la fenêtre du projet. */
  contextLabel: string | null;
  contextColor: string | null;
  updatedAt: Date;
};

export type Note = NoteSummary & {
  body: NoteDoc;
  text: string;
  memoStatus: "pending" | "summarized" | "failed" | null;
  createdAt: Date;
};

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  category: string | null;
  pinned: boolean;
  is_template: boolean;
  source: NoteSource;
  body_text: string;
  event_item_id: string | null;
  updated_at: Date;
  created_at: Date;
  body?: NoteDoc;
  memo_status?: Note["memoStatus"];
};

const SELECT = `SELECT n.item_id, i.title, i.summary, i.context_id, ctx.label AS context_label, ctx.color AS context_color,
                       n.category, n.pinned, n.is_template, n.source, n.body_text, n.event_item_id, i.updated_at, i.created_at`;
/** Les notes et leur casquette : à joindre après `FROM notes n JOIN items i ON i.id = n.item_id`. */
const CONTEXT_JOIN = `LEFT JOIN contexts ctx ON ctx.id = i.context_id`;

function toSummary(r: Row): NoteSummary {
  return {
    id: r.item_id,
    title: r.title,
    excerpt: r.summary,
    category: r.category,
    pinned: r.pinned,
    isTemplate: r.is_template,
    source: r.source,
    words: wordCount(r.body_text),
    eventId: r.event_item_id,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    updatedAt: r.updated_at,
  };
}

const title = z.string().trim().min(1).max(300);
const category = z
  .string()
  .trim()
  .max(60)
  .nullish()
  .transform((v) => v || null);
const contextId = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .nullish();

export const noteInputSchema = z.object({
  title: title.optional(),
  body: noteDocSchema.optional(),
  category,
  contextId,
  /** Point de départ : un modèle fourni (« reunion »…) ou l'identifiant d'une note-modèle. */
  template: z.string().trim().max(60).nullish(),
  isTemplate: z.boolean().default(false),
});

export const notePatchSchema = z
  .object({
    title: title.optional(),
    body: noteDocSchema.optional(),
    category: category.optional(),
    contextId: contextId.optional(),
    pinned: z.boolean().optional(),
    isTemplate: z.boolean().optional(),
  })
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

export async function getNote(db: Queryable, id: string): Promise<Note | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<Row>(
      `${SELECT}, n.body, n.memo_status FROM notes n JOIN items i ON i.id = n.item_id ${CONTEXT_JOIN} WHERE n.item_id = $1 AND i.archived_at IS NULL`,
      [id],
    )
  ).rows[0];
  if (!row) return null;
  return { ...toSummary(row), body: row.body!, text: row.body_text, memoStatus: row.memo_status ?? null, createdAt: row.created_at };
}

export const noteFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  category: z.string().trim().max(60).optional(),
  /** Les notes d'une casquette ou d'un projet. */
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(60)
    .optional(),
  templates: z.boolean().default(false),
  limit: z.number().int().min(1).max(500).default(200),
});

/** Notes (ou modèles), épinglées d'abord ; `q` cherche dans le titre et le texte (plein texte français). */
export async function listNotes(db: Queryable, filter: z.input<typeof noteFilterSchema> = {}): Promise<NoteSummary[]> {
  const f = noteFilterSchema.parse(filter);
  const params: unknown[] = [f.templates];
  const where = ["i.archived_at IS NULL", "n.is_template = $1"];
  if (f.category) {
    params.push(f.category);
    where.push(`n.category = $${params.length}`);
  }
  if (f.contextId) {
    params.push(f.contextId);
    where.push(`i.context_id = $${params.length}`);
  }
  let order = "n.pinned DESC, i.updated_at DESC";
  if (f.q) {
    params.push(f.q);
    const p = `$${params.length}`;
    where.push(`(n.search_vector @@ websearch_to_tsquery('sylas_fr', ${p}) OR i.search_vector @@ websearch_to_tsquery('sylas_fr', ${p})
               OR f_unaccent(lower(i.title)) LIKE '%' || f_unaccent(lower(${p})) || '%')`);
    order = `ts_rank(n.search_vector, websearch_to_tsquery('sylas_fr', ${p})) + ts_rank(i.search_vector, websearch_to_tsquery('sylas_fr', ${p})) DESC, ${order}`;
  }
  params.push(f.limit);
  const rows = (
    await db.query<Row>(
      `${SELECT} FROM notes n JOIN items i ON i.id = n.item_id ${CONTEXT_JOIN} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT $${params.length}`,
      params,
    )
  ).rows;
  return rows.map(toSummary);
}

/** Casquettes et projets qui ont des notes, les plus fournis d'abord : les filtres « Projets » de la liste. */
export async function noteContexts(db: Queryable): Promise<{ id: string; label: string; color: string; notes: number }[]> {
  return (
    await db.query<{ id: string; label: string; color: string; notes: number }>(
      `SELECT c.id, c.label, c.color, count(*)::int AS notes
         FROM notes n JOIN items i ON i.id = n.item_id JOIN contexts c ON c.id = i.context_id
        WHERE i.archived_at IS NULL AND NOT n.is_template
        GROUP BY c.id, c.label, c.color ORDER BY count(*) DESC, c.label`,
    )
  ).rows;
}

/** Catégories utilisées, les plus fréquentes d'abord. */
export async function noteCategories(db: Queryable): Promise<{ name: string; notes: number }[]> {
  return (
    await db.query<{ category: string; notes: string }>(
      `SELECT n.category, count(*)::text AS notes FROM notes n JOIN items i ON i.id = n.item_id
        WHERE i.archived_at IS NULL AND NOT n.is_template AND n.category IS NOT NULL
        GROUP BY n.category ORDER BY count(*) DESC, n.category`,
    )
  ).rows.map((r) => ({ name: r.category, notes: Number(r.notes) }));
}

/**
 * Tient les liens `mentions` d'une note en accord avec son texte : ajoute
 * ceux qui manquent, retire ceux qui ont disparu. Un élément mentionné qui
 * n'existe plus est ignoré (la mention reste dans le texte, grisée).
 */
async function syncMentions(db: Queryable, noteId: string, doc: NoteDoc, actor: Actor): Promise<number> {
  const wanted = docMentions(doc).filter((id) => id !== noteId);
  const existing = (
    await db.query<{ id: string; to_item_id: string }>(
      `SELECT id, to_item_id FROM item_links WHERE from_item_id = $1 AND relation = 'mentions'`,
      [noteId],
    )
  ).rows;
  const alive = wanted.length
    ? new Set(
        (await db.query<{ id: string }>(`SELECT id FROM items WHERE id = ANY($1::uuid[]) AND archived_at IS NULL`, [wanted])).rows.map(
          (r) => r.id,
        ),
      )
    : new Set<string>();
  let linked = 0;
  for (const target of wanted) {
    if (!alive.has(target)) continue;
    await linkItems(db, { fromItemId: noteId, toItemId: target, relation: "mentions" }, actor);
    linked++;
  }
  for (const link of existing) {
    if (!wanted.includes(link.to_item_id)) await unlinkItems(db, link.id, actor);
  }
  return linked;
}

async function templateStart(db: Queryable, template: string): Promise<{ title: string; body: NoteDoc; category: string | null }> {
  if (isBuiltinTemplate(template)) {
    const t = BUILTIN_TEMPLATES[template];
    return { title: t.title, body: t.body(), category: t.category };
  }
  const note = await getNote(db, template);
  if (!note || !note.isTemplate) throw new AppError("NOT_FOUND", "modèle introuvable");
  return { title: note.title, body: note.body, category: note.category };
}

export async function createNote(
  db: Queryable,
  input: z.input<typeof noteInputSchema>,
  actor: Actor,
  options: { source?: NoteSource; externalId?: string; eventId?: string | null; memoText?: string; occurredAt?: Date } = {},
): Promise<string> {
  const data = noteInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const start = data.template ? await templateStart(client, data.template) : null;
    const body = data.body ?? start?.body ?? emptyDoc();
    const text = docText(body);
    const item = await createItem(
      client,
      {
        kind: "note",
        title:
          data.title ??
          (start ? `${start.title} — ${new Intl.DateTimeFormat("fr-BE", { dateStyle: "long" }).format(new Date())}` : "Sans titre"),
        summary: excerpt(text),
        contextId: data.contextId ?? null,
        source: options.externalId ? "notion" : "sylas",
        externalId: options.externalId ?? null,
        occurredAt: options.occurredAt ?? null,
      },
      actor,
    );
    const source = options.source ?? (options.externalId ? "notion" : "sylas");
    await client.query(
      `INSERT INTO notes (item_id, body, body_text, category, is_template, event_item_id, source, memo_text, memo_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        item.id,
        JSON.stringify(body),
        text,
        data.category ?? start?.category ?? null,
        data.isTemplate,
        options.eventId ?? null,
        source,
        options.memoText ?? null,
        source === "memo" ? "pending" : null,
      ],
    );
    const links = await syncMentions(client, item.id, body, actor);
    if (options.eventId) await linkItems(client, { fromItemId: item.id, toItemId: options.eventId, relation: "related" }, actor);
    await emitEvent(client, { type: "note.saved", actor, itemId: item.id, payload: { created: true, words: wordCount(text), links } });
    return item.id;
  });
}

export async function updateNote(db: Queryable, id: string, patch: z.input<typeof notePatchSchema>, actor: Actor): Promise<void> {
  const data = notePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = (
      await client.query<{ body: NoteDoc }>(
        `SELECT n.body FROM notes n JOIN items i ON i.id = n.item_id WHERE n.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF n`,
        [id],
      )
    ).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "note introuvable");
    const body = data.body ?? current.body;
    const text = docText(body);
    await updateItem(
      client,
      id,
      {
        ...(data.title ? { title: data.title } : {}),
        ...(data.contextId !== undefined ? { contextId: data.contextId ?? null } : {}),
        ...(data.body ? { summary: excerpt(text) } : {}),
      },
      actor,
      { emit: false },
    );
    await client.query(
      `UPDATE notes SET body = $2, body_text = $3,
              category = CASE WHEN $4 THEN $5 ELSE category END,
              pinned = coalesce($6, pinned), is_template = coalesce($7, is_template)
        WHERE item_id = $1`,
      [id, JSON.stringify(body), text, data.category !== undefined, data.category ?? null, data.pinned ?? null, data.isTemplate ?? null],
    );
    // L'élément change aussi quand seul le corps change (tri par date de modification).
    await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
    const links = data.body ? await syncMentions(client, id, body, actor) : 0;
    await emitEvent(client, { type: "note.saved", actor, itemId: id, payload: { created: false, words: wordCount(text), links } });
  });
}

export async function removeNote(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getNote(client, id))) throw new AppError("NOT_FOUND", "note introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "notes.note_removed", target: id });
  });
}

/** Note de réunion d'un événement : la note existante, sinon une nouvelle depuis le modèle « Réunion ». */
export async function meetingNote(db: Queryable, eventId: string, actor: Actor): Promise<{ id: string; created: boolean }> {
  return withTransaction(db, async (client) => {
    const event = await getItem(client, eventId);
    if (!event || event.kind !== "event" || event.archived_at) throw new AppError("NOT_FOUND", "événement introuvable");
    // Verrou par événement : deux clics simultanés ne créent qu'une note.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('meeting-note:' || $1))`, [eventId]);
    const existing = (
      await client.query<{ item_id: string }>(
        `SELECT n.item_id FROM notes n JOIN items i ON i.id = n.item_id
          WHERE n.event_item_id = $1 AND i.archived_at IS NULL ORDER BY i.created_at LIMIT 1`,
        [eventId],
      )
    ).rows[0];
    if (existing) return { id: existing.item_id, created: false };
    const day = event.occurred_at
      ? new Intl.DateTimeFormat("fr-BE", { dateStyle: "long", timeZone: "Europe/Brussels" }).format(event.occurred_at)
      : null;
    const id = await createNote(
      client,
      { title: `${event.title}${day ? ` — ${day}` : ""}`.slice(0, 300), template: "reunion", contextId: event.context_id },
      actor,
      { eventId },
    );
    return { id, created: true };
  });
}

/** Notes de réunion d'un ensemble d'événements (agenda). */
export async function meetingNotesFor(db: Queryable, eventIds: string[]): Promise<Map<string, string>> {
  if (!eventIds.length) return new Map();
  const rows = (
    await db.query<{ event_item_id: string; item_id: string }>(
      `SELECT DISTINCT ON (n.event_item_id) n.event_item_id, n.item_id FROM notes n JOIN items i ON i.id = n.item_id
        WHERE n.event_item_id = ANY($1::uuid[]) AND i.archived_at IS NULL ORDER BY n.event_item_id, i.created_at`,
      [eventIds],
    )
  ).rows;
  return new Map(rows.map((r) => [r.event_item_id, r.item_id]));
}

/** Rétroliens : les notes (et autres éléments) qui mentionnent celui-ci. */
export async function backlinks(db: Queryable, itemId: string): Promise<{ id: string; kind: string; title: string }[]> {
  return (
    await db.query<{ id: string; kind: string; title: string }>(
      `SELECT i.id, i.kind, i.title FROM item_links l JOIN items i ON i.id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'mentions' AND i.archived_at IS NULL ORDER BY i.updated_at DESC LIMIT 100`,
      [itemId],
    )
  ).rows;
}

/** Éléments proposés pour un [[lien]] : recherche sur le titre, tous modules confondus. */
export async function mentionCandidates(db: Queryable, q: string, limit = 8): Promise<{ id: string; kind: string; title: string }[]> {
  const query = q.trim().slice(0, 100);
  if (!query) {
    return (
      await db.query<{ id: string; kind: string; title: string }>(
        `SELECT id, kind, title FROM items WHERE archived_at IS NULL AND kind NOT IN ('mail', 'transaction', 'health_record', 'journal_entry')
          ORDER BY updated_at DESC LIMIT $1`,
        [limit],
      )
    ).rows;
  }
  return (
    await db.query<{ id: string; kind: string; title: string }>(
      `SELECT id, kind, title FROM items
        WHERE archived_at IS NULL AND kind NOT IN ('health_record', 'journal_entry')
          AND (f_unaccent(lower(title)) LIKE '%' || f_unaccent(lower($1)) || '%' OR f_unaccent(lower($1)) <% f_unaccent(lower(title)))
        ORDER BY (f_unaccent(lower(title)) LIKE f_unaccent(lower($1)) || '%') DESC, word_similarity(f_unaccent(lower($1)), f_unaccent(lower(title))) DESC,
                 updated_at DESC
        LIMIT $2`,
      [query, limit],
    )
  ).rows;
}

export { parseNoteDoc };
