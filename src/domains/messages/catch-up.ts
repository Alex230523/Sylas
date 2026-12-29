import { z } from "zod";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { addDays, isLocalDate, localDate, startOfLocalDay, weekdayOf } from "../../lib/time";
import { decisionMarks } from "../engagements/decisions";
import { pointsOf, type PointEntry, type Points } from "../engagements/points";
import { quotedEntries } from "./quotes";
import { instantOf } from "./transcript-text";
import { heardVoices, type HeardVoice } from "./transcripts";
import { parseEntry } from "./plain-text";

/**
 * « Rattraper cette conversation » (Communication V7, MSG6, choix 31 à 34, étape 17A) : ce qui compte dans une période
 * choisie, avec les messages d'où cela vient. Relu à chaque demande, jamais enregistré ; rien n'est marqué lu.
 */
export const CATCH_UP_SINCE = ["lecture", "reponse", "jour", "semaine", "mois", "dates"] as const;
export type CatchUpSince = (typeof CATCH_UP_SINCE)[number];

const day = z.string().refine(isLocalDate, "Date invalide.");
export const catchUpQuery = z
  .object({
    since: z.enum(CATCH_UP_SINCE),
    /** Où en était la lecture à l'ouverture : l'ouvrir a pu la faire avancer. Absent : rien n'avait été lu. */
    after: z.string().max(120).optional(),
    from: day.optional(),
    to: day.optional(),
  })
  .refine((q) => q.since !== "dates" || (q.from && q.to && q.from <= q.to), "Choisis deux dates, la première avant la seconde.");

export type CatchUp = {
  /** Mode privé : la conversation se lit, rien n'en est tiré. */
  hidden: boolean;
  from: Date | null;
  until: Date | null;
  incoming: number;
  mine: number;
  authors: string[];
  /** Pièces sans texte : SYLAS ne les a ni écoutées ni regardées. */
  voices: number;
  /** Vocaux transcrits, mais sans un passage sûr. */
  unsureVoices: number;
  files: number;
  points: Points;
  /** Ce qui vient d'un vocal, par « message/phrase » : sa durée, et l'instant de la phrase quand le moteur l'a donné. */
  spoken: Record<string, { duration: number | null; at: number | null }>;
  /** Trop de messages : seuls les plus récents de la période ont été lus. */
  partial: boolean;
  /** Les entrants de ce lot encore non lus, pour les marquer, et ceux d'avant que le même geste marquerait aussi. */
  unread: string[];
  olderUnread: number;
};

const MAX_MESSAGES = 2_000;
/** Avant la période : de quoi savoir d'où vient « plutôt 11 h ». */
const CONTEXT_MESSAGES = 60;

type Row = { id: string; direction: "in" | "out"; content: string; sent_at: Date; sort_key: string };
type Content = { author: string | null; text: string; media: { type?: string; duration?: number }[]; replyTo: string | null };

export async function catchUp(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  input: z.input<typeof catchUpQuery>,
  now = new Date(),
): Promise<CatchUp> {
  const q = catchUpQuery.parse(input);
  const thread = (
    await db.query<{ hidden: boolean; kind: string; read_sort_key: string | null; last_out: string | null }>(
      `SELECT t.private_mode OR t.excluded_at IS NOT NULL AS hidden, t.kind, t.read_sort_key,
              (SELECT max(sort_key) FROM message_entries e WHERE e.thread_id = t.id AND e.direction = 'out' AND e.deleted_at IS NULL) AS last_out
         FROM message_threads t WHERE t.id = $1`,
      [threadId],
    )
  ).rows[0];
  if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
  const empty: CatchUp = {
    hidden: thread.hidden,
    from: null,
    until: null,
    incoming: 0,
    mine: 0,
    authors: [],
    voices: 0,
    unsureVoices: 0,
    files: 0,
    points: { demands: [], changes: [], decisions: [], dates: [] },
    spoken: {},
    partial: false,
    unread: [],
    olderUnread: 0,
  };
  if (thread.hidden) return empty;

  const today = localDate(now);
  const start =
    q.since === "jour"
      ? today
      : q.since === "semaine"
        ? addDays(today, -weekdayOf(today))
        : q.since === "mois"
          ? `${today.slice(0, 8)}01`
          : null;
  const after = q.since === "lecture" ? (q.after ?? null) : q.since === "reponse" ? thread.last_out : null;
  const from = q.since === "dates" ? q.from! : start;
  const rows = (
    await db.query<Row>(
      `SELECT id, direction, content_encrypted AS content, sent_at, sort_key FROM message_entries
        WHERE thread_id = $1 AND deleted_at IS NULL AND ($2::text IS NULL OR sort_key > $2)
          AND ($3::timestamptz IS NULL OR sent_at >= $3) AND ($4::timestamptz IS NULL OR sent_at < $4)
        ORDER BY sort_key DESC, id DESC LIMIT ${MAX_MESSAGES + 1}`,
      [threadId, after, from ? startOfLocalDay(from) : null, q.since === "dates" ? startOfLocalDay(addDays(q.to!, 1)) : null],
    )
  ).rows;
  const partial = rows.length > MAX_MESSAGES;
  const lot = rows.slice(0, MAX_MESSAGES).reverse();
  if (!lot.length) return empty;

  const [before, answers] = await Promise.all([
    db.query<Row>(
      `SELECT id, direction, content_encrypted AS content, sent_at, sort_key FROM message_entries
        WHERE thread_id = $1 AND deleted_at IS NULL AND (sort_key, id) < ($2, $3::uuid) ORDER BY sort_key DESC, id DESC LIMIT ${CONTEXT_MESSAGES}`,
      [threadId, lot[0]!.sort_key, lot[0]!.id],
    ),
    // Une réponse venue après la période règle quand même la demande.
    db.query<Row>(
      `SELECT id, direction, content_encrypted AS content, sent_at, sort_key FROM message_entries
        WHERE thread_id = $1 AND deleted_at IS NULL AND direction = 'out' AND (sort_key, id) > ($2, $3::uuid) ORDER BY sort_key, id LIMIT 200`,
      [threadId, lot.at(-1)!.sort_key, lot.at(-1)!.id],
    ),
  ]);
  const read = await readForPoints(db, keys, threadId, [...before.rows.reverse(), ...lot, ...answers.rows]);
  const inLot = new Set(lot.map((r) => r.id));
  const entries = read.map(({ content: _content, heard: _heard, ...e }) => ({ ...e, context: !inLot.has(e.id) }));
  const shown = read.filter((e) => inLot.has(e.id));
  const incoming = shown.filter((e) => !e.mine);
  const silent = incoming.filter((e) => !e.text.trim() && !e.heard).flatMap((e) => e.content.media);
  const points = pointsOf(entries, {
    group: thread.kind !== "direct",
    marks: await decisionMarks(
      db,
      lot.map((r) => r.id),
    ),
  });
  const spoken: CatchUp["spoken"] = {};
  const voiced = new Map(read.filter((e) => e.heard).map((e) => [e.id, e]));
  for (const p of [...points.demands, ...points.changes, ...points.decisions, ...points.dates]) {
    const e = voiced.get(p.entryId);
    if (e)
      spoken[`${p.entryId}/${p.text}`] = {
        duration: e.content.media.find((m) => m.type === "audio")?.duration ?? null,
        at: instantOf(e.heard!.passages, p.text),
      };
  }
  const unreadKey = (key: string) => thread.read_sort_key === null || key > thread.read_sort_key;
  const older = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM message_entries WHERE thread_id = $1 AND direction = 'in' AND deleted_at IS NULL
        AND ($2::text IS NULL OR sort_key > $2) AND (sort_key, id) < ($3, $4::uuid)`,
    [threadId, thread.read_sort_key, lot[0]!.sort_key, lot[0]!.id],
  );
  return {
    hidden: false,
    from: lot[0]!.sent_at,
    until: lot.at(-1)!.sent_at,
    incoming: incoming.length,
    mine: shown.length - incoming.length,
    authors: [...new Set(incoming.flatMap((e) => (e.author ? [e.author] : [])))].sort((a, b) => a.localeCompare(b, "fr")),
    voices: silent.filter((m) => m.type === "audio").length,
    files: silent.filter((m) => m.type !== "audio").length,
    unsureVoices: incoming.filter((e) => e.heard && !e.text.trim()).length,
    points,
    spoken,
    partial,
    unread: lot.filter((r) => r.direction === "in" && unreadKey(r.sort_key)).map((r) => r.id),
    olderUnread: older.rows[0]!.n,
  };
}

/** Des lignes de messages, déchiffrées, avec le message auquel chacune répond. */
export async function readForPoints(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  rows: readonly Pick<Row, "id" | "direction" | "content" | "sent_at">[],
): Promise<(PointEntry & { content: Content; heard: HeardVoice | null })[]> {
  const contents = rows.map((r) => parseEntry(decryptField(keys, r.content, `message_entries/${r.id}`)) as Content);
  const quoted = await quotedEntries(
    db,
    keys,
    threadId,
    contents.map((c) => c.replyTo),
  );
  // Un vocal seul se lit par sa transcription ; un vocal accompagné d'un texte, par ce texte.
  const heard = await heardVoices(
    db,
    keys,
    rows.flatMap((r, i) => (contents[i]!.text.trim() || !contents[i]!.media.length ? [] : [r.id])),
  );
  return rows.map((r, i) => {
    const content = contents[i]!;
    return {
      id: r.id,
      author: content.author,
      mine: r.direction === "out",
      at: r.sent_at,
      text: content.text.trim() ? content.text : (heard.get(r.id)?.text ?? ""),
      replyTo: (content.replyTo && quoted.get(content.replyTo)?.id) || null,
      content,
      heard: heard.get(r.id) ?? null,
    };
  });
}
