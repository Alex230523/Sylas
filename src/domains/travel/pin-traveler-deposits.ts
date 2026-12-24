import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { parsePinTravelerExport } from "./pin-traveler";
import {
  applyPinTravelerImport,
  importInputSchema,
  importOptionsSchema,
  previewPinTravelerImport,
  type ImportPreview,
  type ImportReport,
  type PreviewCounts,
} from "./pin-traveler-import";

/**
 * Dossier surveillé (atlas, lot 6) : l'agent du Mac dépose dans SYLAS les
 * exports Pin Traveler qu'Alex a mis dans son dossier iCloud. L'export depuis
 * Pin Traveler reste un geste d'Alex ; SYLAS ne se connecte à rien.
 *
 * Un dépôt n'écrit AUCUN lieu : il attend dans « Sources et imports », avec le
 * même aperçu qu'un import manuel, jusqu'à ce qu'Alex le confirme ou l'écarte.
 * Le texte des fichiers n'est gardé que jusque-là. Le même dépôt envoyé deux
 * fois ne fait qu'une ligne ; des fichiers sans rien de nouveau sont notés
 * « rien à décider » et leur texte n'est pas gardé.
 */
const filesSchema = importInputSchema.shape.files;
export const depositInputSchema = z.object({ files: filesSchema });

export type Deposit = {
  id: string;
  receivedAt: string;
  status: "pending" | "applied" | "dismissed" | "empty";
  decidedAt: string | null;
  files: string[];
  counts: Partial<PreviewCounts>;
};
export type WatchStatus = {
  paused: boolean;
  lastAttemptAt: string | null;
  lastAttemptOk: boolean | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  pending: number;
};
export type DepositReceipt = { id: string; status: Deposit["status"]; duplicate: boolean; message: string };

const digestOf = (files: readonly { name: string; text: string }[]) =>
  createHash("sha256")
    .update(
      files
        .map((f) => createHash("sha256").update(f.text, "utf8").digest("hex"))
        .sort()
        .join("|"),
    )
    .digest("hex");

/** Note une tentative du dossier surveillé : l'heure et l'issue, jamais un nom de fichier ni un contenu. */
async function noteAttempt(db: Queryable, ok: boolean, error: string | null): Promise<void> {
  await db.query(
    `UPDATE travel_import_watch SET last_attempt_at = now(), last_attempt_ok = $1, last_error = $2,
            last_success_at = CASE WHEN $1 THEN now() ELSE last_success_at END`,
    [ok, error ? error.slice(0, 200) : null],
  );
}

/** Un dépôt refusé (fichier illisible, surveillance suspendue) se voit dans l'état du dossier. */
export async function noteDepositFailure(db: Queryable, reason: string): Promise<void> {
  await noteAttempt(db, false, reason);
}

export async function watchStatus(db: Queryable): Promise<WatchStatus> {
  const row = (
    await db.query<{
      paused: boolean;
      last_attempt_at: Date | null;
      last_attempt_ok: boolean | null;
      last_success_at: Date | null;
      last_error: string | null;
      pending: number;
    }>(
      `SELECT w.paused, w.last_attempt_at, w.last_attempt_ok, w.last_success_at, w.last_error,
              (SELECT count(*)::int FROM travel_import_deposits WHERE status = 'pending') AS pending
         FROM travel_import_watch w`,
    )
  ).rows[0]!;
  return {
    paused: row.paused,
    lastAttemptAt: row.last_attempt_at?.toISOString() ?? null,
    lastAttemptOk: row.last_attempt_ok,
    lastSuccessAt: row.last_success_at?.toISOString() ?? null,
    lastError: row.last_error,
    pending: row.pending,
  };
}

export async function setWatchPaused(db: Queryable, paused: boolean, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE travel_import_watch SET paused = $1`, [paused]);
    await emitEvent(client, { type: "travel.watch_changed", actor, payload: { paused } });
  });
}

/** Reçoit un dépôt de l'agent. Rien n'est écrit dans les lieux : le dépôt attend Alex. */
export async function depositExport(db: Queryable, input: z.input<typeof depositInputSchema>, actor: Actor): Promise<DepositReceipt> {
  const data = depositInputSchema.parse(input);
  if ((await watchStatus(db)).paused) throw new AppError("CONFLICT", "le dossier surveillé est suspendu dans SYLAS");
  const parsed = parsePinTravelerExport(data.files);
  if (!parsed.files.some((f) => f.kind)) throw new AppError("INVALID_INPUT", "aucun de ces fichiers n'est un export Pin Traveler");
  const digest = digestOf(data.files);
  return withTransaction(db, async (client) => {
    const known = (
      await client.query<{ id: string; status: Deposit["status"] }>(
        `SELECT id::text, status FROM travel_import_deposits WHERE digest = $1`,
        [digest],
      )
    ).rows[0];
    if (known) {
      await noteAttempt(client, true, null);
      return { id: known.id, status: known.status, duplicate: true, message: "Déjà reçu : rien de plus à faire." };
    }
    const counts = (await previewPinTravelerImport(client, { files: data.files })).counts;
    const nothing = counts.created + counts.matched + counts.updated + counts.tripsCreated === 0;
    const row = (
      await client.query<{ id: string }>(
        `INSERT INTO travel_import_deposits (digest, files, status, decided_at, summary)
         VALUES ($1, $2, $3, CASE WHEN $3 = 'empty' THEN now() END, $4) RETURNING id::text`,
        [
          digest,
          // Rien de nouveau : seuls les noms sont gardés.
          JSON.stringify(data.files.map((f) => (nothing ? { name: f.name } : { name: f.name, text: f.text }))),
          nothing ? "empty" : "pending",
          JSON.stringify(counts),
        ],
      )
    ).rows[0]!;
    await noteAttempt(client, true, null);
    await emitEvent(client, { type: "travel.import_deposited", actor, payload: { files: data.files.length, pending: !nothing } });
    return {
      id: row.id,
      status: nothing ? "empty" : "pending",
      duplicate: false,
      message: nothing ? "Reçu : rien de nouveau dans ces fichiers." : "Reçu : en attente de ta validation dans SYLAS.",
    };
  });
}

export async function listDeposits(db: Queryable, limit = 20): Promise<Deposit[]> {
  return (
    await db.query<{
      id: string;
      received_at: Date;
      status: Deposit["status"];
      decided_at: Date | null;
      names: string[];
      summary: Partial<PreviewCounts>;
    }>(
      `SELECT id::text, received_at, status, decided_at, summary,
              ARRAY(SELECT f->>'name' FROM jsonb_array_elements(files) AS f) AS names
         FROM travel_import_deposits
        ORDER BY (status = 'pending') DESC, received_at DESC, id LIMIT $1`,
      [limit],
    )
  ).rows.map((r) => ({
    id: r.id,
    receivedAt: r.received_at.toISOString(),
    status: r.status,
    decidedAt: r.decided_at?.toISOString() ?? null,
    files: r.names,
    counts: r.summary,
  }));
}

async function pendingFiles(db: Queryable, id: string, lock = false): Promise<{ name: string; text: string }[]> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "dépôt introuvable");
  const row = (
    await db.query<{ status: Deposit["status"]; files: { name: string; text?: string }[] }>(
      `SELECT status, files FROM travel_import_deposits WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "dépôt introuvable");
  if (row.status !== "pending") throw new AppError("CONFLICT", "ce dépôt a déjà été traité");
  return row.files.map((f) => ({ name: f.name, text: f.text ?? "" }));
}

/** Le même aperçu qu'un import manuel, pour un dépôt en attente. Lecture seule. */
export async function previewDeposit(db: Queryable, id: string, options: z.input<typeof importOptionsSchema> = {}): Promise<ImportPreview> {
  return previewPinTravelerImport(db, { files: await pendingFiles(db, id), options });
}

const settle = (db: Queryable, id: string, status: "applied" | "dismissed", batchId: string | null) =>
  db.query(
    `UPDATE travel_import_deposits
        SET status = $2, decided_at = now(), batch_id = $3,
            files = (SELECT jsonb_agg(jsonb_build_object('name', f->>'name')) FROM jsonb_array_elements(files) AS f)
      WHERE id = $1`,
    [id, status, batchId],
  );

/** Alex valide le dépôt : il devient un lot, comme un import manuel, et son texte n'est plus gardé. */
export async function applyDeposit(
  db: Queryable,
  id: string,
  options: z.input<typeof importOptionsSchema>,
  actor: Actor,
  today = localDate(),
): Promise<ImportReport> {
  return withTransaction(db, async (client) => {
    const files = await pendingFiles(client, id, true);
    const report = await applyPinTravelerImport(client, { files, options }, actor, today, "watched_folder");
    await settle(client, id, "applied", report.batchId);
    return report;
  });
}

/** Alex écarte le dépôt : rien n'est écrit, son texte n'est plus gardé. */
export async function dismissDeposit(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await pendingFiles(client, id, true);
    await settle(client, id, "dismissed", null);
    await audit(client, { actor, action: "travel.deposit_dismissed", target: id });
  });
}
