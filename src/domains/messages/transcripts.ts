import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptBytes, decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import type { EntryMedia } from "./threads";
import { passagesOf, sureText, type Passage, type Segment } from "./transcript-text";

/**
 * Le texte des vocaux (Communication V7, MSG9, étape 17B, ADR 0066). Un vocal qu'Alex a demandé et qui est arrivé est
 * transcrit par un moteur local ; aucun ancien vocal n'est demandé pour être transcrit, aucun service distant n'est appelé.
 * Une conversation privée ou exclue n'est jamais transcrite. Le moteur est derrière un port : un faux en tests, le vrai
 * dans src/connectors/transcription.
 */
export type Transcriber = {
  model: string;
  transcribe(bytes: Buffer): Promise<{ language: string | null; segments: Segment[] }>;
};
export const TRANSCRIPT_ERRORS = ["illisible", "trop_long", "moteur", "delai"] as const;
export type TranscriptErrorCode = (typeof TRANSCRIPT_ERRORS)[number];

/** `indisponible` : le moteur n'a pas été joint, ce vocal n'y est pour rien. */
export class TranscriptionError extends Error {
  constructor(readonly code: "indisponible" | Exclude<TranscriptErrorCode, "trop_long">) {
    super(`transcription : ${code}`);
    this.name = "TranscriptionError";
  }
}

const MAX_ATTEMPTS = 3;
export const MAX_VOICE_SECONDS = 30 * 60;
/** Au-delà, un essai « en cours » est celui d'un worker arrêté en route. */
const STALE = "40 minutes";
const RETRY_AFTER = "10 minutes";

const contextOf = (entryId: string, index: number) => `message_transcripts/${entryId}/${index}`;
type Row = {
  entry_id: string;
  media_index: number;
  status: "running" | "ready" | "empty" | "failed" | null;
  error: TranscriptErrorCode | null;
  content: string | null;
  language: string | null;
  model: string | null;
  has_file: boolean;
  private_mode: boolean;
  excluded: boolean;
};

export type VoiceState = {
  index: number;
  /** « absent » : aucun moteur installé ; « attente » : il va l'écouter ou l'écoute. */
  state: "pret" | "vide" | "echec" | "attente" | "absent" | "prive" | "exclu";
  error: TranscriptErrorCode | null;
  passages: Passage[];
  language: string | null;
  model: string | null;
  /** Le son est encore dans SYLAS : on peut réessayer, et aller à un instant. */
  hasFile: boolean;
};

/** Où en est le texte de chaque son de ces messages ; rien pour un son jamais demandé. */
export async function voiceStates(db: Queryable, keys: Keyring, entryIds: string[], engine: boolean): Promise<Map<string, VoiceState[]>> {
  const out = new Map<string, VoiceState[]>();
  if (!entryIds.length) return out;
  const rows = await db.query<Row>(
    `SELECT e.id AS entry_id, p.media_index, x.status, x.error, x.content_encrypted AS content, x.language, x.model,
            f.id IS NOT NULL AS has_file, t.private_mode, t.excluded_at IS NOT NULL AS excluded
       FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
       JOIN LATERAL (SELECT media_index FROM message_transcripts WHERE entry_id = e.id
                     UNION SELECT media_index FROM message_media_files WHERE entry_id = e.id AND status = 'ready' AND mime LIKE 'audio/%') p ON true
       LEFT JOIN message_transcripts x ON x.entry_id = e.id AND x.media_index = p.media_index
       LEFT JOIN message_media_files f ON f.entry_id = e.id AND f.media_index = p.media_index AND f.status = 'ready'
      WHERE e.id = ANY($1) AND e.deleted_at IS NULL ORDER BY p.media_index`,
    [entryIds],
  );
  for (const r of rows.rows) {
    const state: VoiceState["state"] | null =
      r.status === "ready"
        ? "pret"
        : r.status === "empty"
          ? "vide"
          : r.status === "failed"
            ? "echec"
            : r.excluded
              ? "exclu"
              : r.private_mode
                ? "prive"
                : !engine
                  ? "absent"
                  : r.has_file
                    ? "attente"
                    : null;
    // Le son a été effacé avant la fin : comme s'il n'avait jamais été demandé.
    if (!state) continue;
    out.set(r.entry_id, [
      ...(out.get(r.entry_id) ?? []),
      {
        index: r.media_index,
        state,
        error: r.error,
        passages: r.content ? (JSON.parse(decryptField(keys, r.content, contextOf(r.entry_id, r.media_index))) as Passage[]) : [],
        language: r.language,
        model: r.model,
        hasFile: r.has_file,
      },
    ]);
  }
  return out;
}

/** Le texte de la pièce suivie par l'écran pendant qu'il attend. */
export async function voiceOfFile(db: Queryable, keys: Keyring, fileId: string, engine: boolean): Promise<VoiceState | null> {
  const file = (
    await db.query<{ entry_id: string; media_index: number }>(`SELECT entry_id, media_index FROM message_media_files WHERE id = $1`, [
      fileId,
    ])
  ).rows[0];
  if (!file) return null;
  return (await voiceStates(db, keys, [file.entry_id], engine)).get(file.entry_id)?.find((v) => v.index === file.media_index) ?? null;
}

type Job = { id: string; entry_id: string; media_index: number; content: Buffer; body: string };

/**
 * Le prochain son à écouter, réservé avant d'appeler le moteur : si le worker tombe pendant l'essai, cet essai compte, et
 * un son qui ferait tomber le moteur n'est pas repris sans fin.
 */
async function claimNext(db: Queryable): Promise<Job | null> {
  return withTransaction(db, async (client) => {
    const job = (
      await client.query<Job>(
        `SELECT f.id, f.entry_id, f.media_index, f.content, e.content_encrypted AS body
           FROM message_media_files f JOIN message_entries e ON e.id = f.entry_id JOIN message_threads t ON t.id = e.thread_id
           LEFT JOIN message_transcripts x ON x.entry_id = f.entry_id AND x.media_index = f.media_index
          WHERE f.status = 'ready' AND f.mime LIKE 'audio/%' AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode
            AND (x.entry_id IS NULL
                 OR (x.attempts < ${MAX_ATTEMPTS} AND ((x.status = 'failed' AND x.updated_at < now() - interval '${RETRY_AFTER}')
                                                    OR (x.status = 'running' AND x.updated_at < now() - interval '${STALE}'))))
          ORDER BY f.received_at DESC LIMIT 1 FOR UPDATE OF f SKIP LOCKED`,
      )
    ).rows[0];
    if (!job) return null;
    await client.query(
      `INSERT INTO message_transcripts (entry_id, media_index, status) VALUES ($1, $2, 'running')
       ON CONFLICT (entry_id, media_index) DO UPDATE SET status = 'running', error = NULL, attempts = message_transcripts.attempts + 1, updated_at = now()`,
      [job.entry_id, job.media_index],
    );
    return job;
  });
}

type Outcome = { passages: Passage[]; language: string | null } | { error: TranscriptErrorCode };

/** Rien ne s'écrit si, pendant l'écoute, le message a disparu ou la conversation est devenue privée ou exclue. */
async function record(db: Queryable, keys: Keyring, job: Job, model: string, outcome: Outcome, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const open = await client.query(
      `SELECT 1 FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
        WHERE e.id = $1 AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode FOR UPDATE OF e, t`,
      [job.entry_id],
    );
    if (!open.rowCount) {
      await client.query(`DELETE FROM message_transcripts WHERE entry_id = $1 AND media_index = $2 AND status = 'running'`, [
        job.entry_id,
        job.media_index,
      ]);
      return;
    }
    const error = "error" in outcome ? outcome.error : null;
    const passages = "error" in outcome ? [] : outcome.passages;
    const status = error ? "failed" : passages.length ? "ready" : "empty";
    const written = await client.query(
      `UPDATE message_transcripts SET status = $3, error = $4, content_encrypted = $5, language = $6, model = $7, updated_at = now(),
              attempts = CASE WHEN $4 IN ('illisible', 'trop_long') THEN ${MAX_ATTEMPTS} ELSE attempts END
        WHERE entry_id = $1 AND media_index = $2 AND status = 'running'`,
      [
        job.entry_id,
        job.media_index,
        status,
        error,
        status === "ready" ? encryptField(keys, JSON.stringify(passages), contextOf(job.entry_id, job.media_index)) : null,
        "error" in outcome ? null : outcome.language,
        model,
      ],
    );
    if (written.rowCount) await emitEvent(client, { type: "messages.transcript_changed", actor, payload: { status } });
  });
}

/** Une passe du worker, un son à la fois. Le moteur injoignable arrête la passe et rend sa place au vocal. */
export async function transcribePending(db: Queryable, keys: Keyring, engine: Transcriber, actor: Actor, limit = 5): Promise<number> {
  let done = 0;
  while (done < limit) {
    const job = await claimNext(db);
    if (!job) break;
    const media = (JSON.parse(decryptField(keys, job.body, `message_entries/${job.entry_id}`)) as { media: EntryMedia[] }).media[
      job.media_index
    ];
    let outcome: Outcome;
    if ((media?.duration ?? 0) > MAX_VOICE_SECONDS) outcome = { error: "trop_long" };
    else
      try {
        const heard = await engine.transcribe(decryptBytes(keys, job.content, `message-media:${job.id}`));
        outcome = { passages: passagesOf(heard.segments), language: heard.language };
      } catch (error) {
        const code = error instanceof TranscriptionError ? error.code : "moteur";
        if (code === "indisponible") {
          await db.query(
            `WITH first AS (DELETE FROM message_transcripts WHERE entry_id = $1 AND media_index = $2 AND status = 'running' AND attempts = 1)
             UPDATE message_transcripts SET status = 'failed', error = 'moteur', attempts = attempts - 1, updated_at = now()
              WHERE entry_id = $1 AND media_index = $2 AND status = 'running' AND attempts > 1`,
            [job.entry_id, job.media_index],
          );
          throw error;
        }
        outcome = { error: code };
      }
    await record(db, keys, job, engine.model, outcome, actor);
    done++;
  }
  return done;
}

export const transcriptRetryInput = z.strictObject({ entryId: z.uuid(), index: z.number().int().min(0).max(19) });

/** Réessayer, à la demande d'Alex : le son doit encore être là. */
export async function retryTranscript(db: Queryable, input: z.infer<typeof transcriptRetryInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const file = await client.query(`SELECT 1 FROM message_media_files WHERE entry_id = $1 AND media_index = $2 AND status = 'ready'`, [
      input.entryId,
      input.index,
    ]);
    if (!file.rowCount) throw new AppError("NOT_FOUND", "Le son n'est plus dans SYLAS : demande-le d'abord avec « Écouter ».");
    const removed = await client.query(
      `DELETE FROM message_transcripts WHERE entry_id = $1 AND media_index = $2 AND status IN ('failed', 'empty')`,
      [input.entryId, input.index],
    );
    if (removed.rowCount) await emitEvent(client, { type: "messages.transcript_changed", actor, payload: { status: "asked" } });
    return { asked: true };
  });
}

export type TranscriptOverview = { ready: number; empty: number; failed: number; waiting: number };

/** Pour les réglages : des nombres, jamais un texte ni une conversation. */
export async function transcriptOverview(db: Queryable): Promise<TranscriptOverview> {
  return (
    await db.query<TranscriptOverview>(
      `SELECT (SELECT count(*)::int FROM message_transcripts WHERE status = 'ready') AS ready,
              (SELECT count(*)::int FROM message_transcripts WHERE status = 'empty') AS empty,
              (SELECT count(*)::int FROM message_transcripts WHERE status = 'failed') AS failed,
              (SELECT count(*)::int FROM message_media_files f JOIN message_entries e ON e.id = f.entry_id JOIN message_threads t ON t.id = e.thread_id
                 LEFT JOIN message_transcripts x ON x.entry_id = f.entry_id AND x.media_index = f.media_index
                WHERE f.status = 'ready' AND f.mime LIKE 'audio/%' AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode
                  AND (x.entry_id IS NULL OR x.status = 'running')) AS waiting`,
    )
  ).rows[0]!;
}

export type HeardVoice = { text: string; passages: Passage[] };

/** Ce que les vocaux de ces messages disent, passages sûrs seulement ; `text` vide : transcrit, mais rien de sûr. */
export async function heardVoices(db: Queryable, keys: Keyring, entryIds: readonly string[]): Promise<Map<string, HeardVoice>> {
  if (!entryIds.length) return new Map();
  const rows = await db.query<{ entry_id: string; media_index: number; content: string }>(
    `SELECT entry_id, media_index, content_encrypted AS content FROM message_transcripts
      WHERE entry_id = ANY($1) AND status = 'ready' ORDER BY entry_id, media_index DESC`,
    [entryIds],
  );
  // Un message n'a presque jamais deux sons ; le premier l'emporte.
  return new Map(
    rows.rows.map((r) => {
      const passages = JSON.parse(decryptField(keys, r.content, contextOf(r.entry_id, r.media_index))) as Passage[];
      return [r.entry_id, { text: sureText(passages), passages }];
    }),
  );
}
