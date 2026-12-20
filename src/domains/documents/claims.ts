import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate, localDate } from "../../lib/time";
import { archiveTask, createTask } from "../tasks/tasks";
import { lockRow, readRow, verifiedTerms } from "./coverage";
import {
  canMove,
  CLAIM_STATUSES,
  deadlineFrom,
  needsReminder,
  parseDelay,
  REMINDER_TITLES,
  reminderOn,
  TRIGGER_KIND_IDS,
  type ClaimStatus,
  type TriggerKind,
} from "./employment-insurance";
import { openText, sealText } from "./secure";

/**
 * Demandes de remboursement (plan unique 38) : à préparer, envoyé,
 * complément demandé, remboursé, refusé. Le fait, la garantie, la clause et
 * les justificatifs sont chiffrés ; le rappel est une tâche au titre neutre
 * (l'agenda ne dit rien de médical). SYLAS n'envoie rien : « Envoyé » est ce
 * qu'Alex déclare avoir fait.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export const CLAIM_CONTEXT = (id: string) => `coverage-claim:${id}:data`;

type StoredClaim = {
  triggerKind: TriggerKind;
  triggerOn: string;
  guarantee: string;
  /** La clause de délai vérifiée choisie, telle qu'elle était au moment de la demande. */
  delayClause: string | null;
  proofs: { text: string; done: boolean }[];
  note: string | null;
  sentOn: string | null;
  /** Date limite d'un complément, lue dans le courrier de l'assureur et saisie par Alex. */
  complementDueOn: string | null;
  amountCents: number | null;
  history: { status: ClaimStatus; at: string }[];
};

type ClaimRow = {
  id: string;
  coverage_document_id: string;
  status: ClaimStatus;
  deadline_on: string | null;
  reminder_task_id: string | null;
  reminder_cancelled: boolean;
  data_enc: string;
};

const dateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");

export const claimInputSchema = z.object({
  coverageDocumentId: z.uuid(),
  triggerKind: z.enum(TRIGGER_KIND_IDS),
  triggerOn: dateSchema,
  guarantee: z.string().trim().min(1).max(500),
  delayClause: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
  note: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
});

async function lockClaim(db: Queryable, id: string): Promise<ClaimRow> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  const row = (
    await db.query<ClaimRow>(
      `SELECT id, coverage_document_id, status, deadline_on::text, reminder_task_id, reminder_cancelled, data_enc
         FROM coverage_claims WHERE id = $1 FOR UPDATE`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "demande introuvable");
  return row;
}

const readClaim = (keyring: Keyring, row: Pick<ClaimRow, "id" | "data_enc">) =>
  JSON.parse(openText(keyring, row.data_enc, CLAIM_CONTEXT(row.id))!) as StoredClaim;
const sealClaim = (keyring: Keyring, id: string, data: StoredClaim) => sealText(keyring, JSON.stringify(data), CLAIM_CONTEXT(id));

async function claimChanged(
  db: Queryable,
  actor: Actor,
  coverageDocumentId: string,
  action: "created" | "status" | "proof" | "reminder_cancelled" | "reminder_restored" | "deleted",
  status: ClaimStatus | null,
  reminder: boolean,
): Promise<void> {
  await emitEvent(db, { type: "document.claim_changed", actor, itemId: coverageDocumentId, payload: { action, status, reminder } });
}

/** La date à rappeler pour l'état présent, ou null : préparer jusqu'à la limite, ou envoyer le complément. */
function reminderDate(
  status: ClaimStatus,
  data: StoredClaim,
  deadline: string | null,
  today: string,
): { on: string; title: string } | null {
  if (status === "to_prepare" && deadline) return { on: reminderOn(deadline, data.triggerOn, today), title: REMINDER_TITLES.prepare };
  if (status === "info_requested" && data.complementDueOn) {
    return { on: reminderOn(data.complementDueOn, today, today), title: REMINDER_TITLES.complement };
  }
  return null;
}

/** Remet la tâche de rappel d'accord avec l'état : la ferme, et en pose une nouvelle si l'état le demande. */
async function syncReminder(
  db: Queryable,
  row: ClaimRow,
  status: ClaimStatus,
  data: StoredClaim,
  actor: Actor,
  today: string,
): Promise<string | null> {
  if (row.reminder_task_id) {
    await archiveTask(db, row.reminder_task_id, actor);
  }
  const wanted = needsReminder(status) && !row.reminder_cancelled ? reminderDate(status, data, row.deadline_on, today) : null;
  if (!wanted) return null;
  // Titre neutre, sans note : l'agenda et Aujourd'hui ne montrent ni le fait ni la garantie.
  const task = await createTask(db, { title: wanted.title, dueOn: wanted.on, contextId: "sante" }, actor);
  return task.id;
}

/**
 * Ouvre une demande. La garantie et la clause de délai doivent être des
 * lignes VÉRIFIÉES de la couverture active ; sans clause vérifiée, ou si elle
 * ne dit pas de durée, l'échéance est inconnue et aucun rappel n'est posé.
 */
export async function createClaim(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof claimInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<{ id: string; deadlineOn: string | null }> {
  const data = claimInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const coverage = await lockRow(client, data.coverageDocumentId);
    if (!coverage) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    if (coverage.activation !== "active") {
      throw new AppError(
        "CONFLICT",
        coverage.activation === "pending" ? "cette couverture est encore à confirmer" : "cette couverture est terminée",
      );
    }
    const annex = coverage.annex_document_id ? await lockRow(client, coverage.annex_document_id) : undefined;
    const terms = verifiedTerms(readRow(keyring, coverage).fields, annex ? readRow(keyring, annex).fields : null);
    if (!terms.guarantees.includes(data.guarantee)) throw new AppError("INVALID_INPUT", "choisis une garantie vérifiée de la fiche");
    if (data.delayClause && !terms.deadlines.includes(data.delayClause)) {
      throw new AppError("INVALID_INPUT", "le délai doit être une ligne vérifiée de la fiche");
    }
    if (data.triggerOn > today) throw new AppError("INVALID_INPUT", "le fait déclencheur ne peut pas être dans le futur");

    // Doublon : même couverture, même date, même garantie.
    const existing = (
      await client.query<{ id: string; data_enc: string }>(`SELECT id, data_enc FROM coverage_claims WHERE coverage_document_id = $1`, [
        data.coverageDocumentId,
      ])
    ).rows;
    if (
      existing.some((r) => {
        const other = readClaim(keyring, r);
        return other.triggerOn === data.triggerOn && other.guarantee === data.guarantee;
      })
    ) {
      throw new AppError("CONFLICT", "une demande existe déjà pour cette garantie à cette date");
    }

    const delay = data.delayClause ? parseDelay(data.delayClause) : null;
    const deadlineOn = delay ? deadlineFrom(data.triggerOn, delay) : null;
    const id = crypto.randomUUID();
    const stored: StoredClaim = {
      triggerKind: data.triggerKind,
      triggerOn: data.triggerOn,
      guarantee: data.guarantee,
      delayClause: data.delayClause,
      proofs: terms.proofs.map((text) => ({ text, done: false })),
      note: data.note,
      sentOn: null,
      complementDueOn: null,
      amountCents: null,
      history: [{ status: "to_prepare", at: today }],
    };
    const row: ClaimRow = {
      id,
      coverage_document_id: data.coverageDocumentId,
      status: "to_prepare",
      deadline_on: deadlineOn,
      reminder_task_id: null,
      reminder_cancelled: false,
      data_enc: "",
    };
    const reminder = await syncReminder(client, row, "to_prepare", stored, actor, today);
    await client.query(
      `INSERT INTO coverage_claims (id, coverage_document_id, status, deadline_on, reminder_task_id, data_enc) VALUES ($1, $2, 'to_prepare', $3, $4, $5)`,
      [id, data.coverageDocumentId, deadlineOn, reminder, sealClaim(keyring, id, stored)],
    );
    await claimChanged(client, actor, data.coverageDocumentId, "created", "to_prepare", reminder !== null);
    return { id, deadlineOn };
  });
}

export const claimStatusSchema = z.object({
  id: z.uuid(),
  status: z.enum(CLAIM_STATUSES),
  /** Envoyé : le jour où Alex a envoyé (aujourd'hui par défaut). */
  on: dateSchema.nullish(),
  /** Complément demandé : la date limite écrite par l'assureur, si elle est connue. */
  complementDueOn: dateSchema.nullish(),
  /** Remboursé : le montant reçu, en euros, si Alex le note. */
  amount: z.number().min(0).max(1_000_000).nullish(),
});

/** Change l'état d'une demande (ce qu'Alex déclare) ; le rappel suit, sans jamais rien envoyer. */
export async function setClaimStatus(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof claimStatusSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = claimStatusSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockClaim(client, data.id);
    if (!canMove(row.status, data.status)) throw new AppError("CONFLICT", "ce passage n'est pas possible depuis l'état actuel");
    const stored = readClaim(keyring, row);
    if (data.status === "sent") stored.sentOn = data.on ?? today;
    if (data.status === "info_requested") stored.complementDueOn = data.complementDueOn ?? null;
    if (data.status === "reimbursed" && data.amount !== undefined && data.amount !== null)
      stored.amountCents = Math.round(data.amount * 100);
    stored.history.push({ status: data.status, at: today });
    const reminder = await syncReminder(client, row, data.status, stored, actor, today);
    await client.query(`UPDATE coverage_claims SET status = $2, reminder_task_id = $3, data_enc = $4, updated_at = now() WHERE id = $1`, [
      row.id,
      data.status,
      reminder,
      sealClaim(keyring, row.id, stored),
    ]);
    await claimChanged(client, actor, row.coverage_document_id, "status", data.status, reminder !== null);
  });
}

export const claimProofSchema = z.object({ id: z.uuid(), index: z.number().int().min(0).max(50), done: z.boolean() });

export async function setClaimProof(db: Queryable, keyring: Keyring, input: z.input<typeof claimProofSchema>, actor: Actor): Promise<void> {
  const { id, index, done } = claimProofSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockClaim(client, id);
    const stored = readClaim(keyring, row);
    if (!stored.proofs[index]) throw new AppError("NOT_FOUND", "justificatif introuvable");
    stored.proofs[index]!.done = done;
    await client.query(`UPDATE coverage_claims SET data_enc = $2, updated_at = now() WHERE id = $1`, [id, sealClaim(keyring, id, stored)]);
    await claimChanged(client, actor, row.coverage_document_id, "proof", row.status, row.reminder_task_id !== null);
  });
}

export const claimReminderSchema = z.object({ id: z.uuid(), cancelled: z.boolean() });

/** Annuler le rappel : la tâche se ferme, et aucun changement d'état ne la recrée tant qu'Alex ne le rétablit pas. */
export async function setClaimReminder(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof claimReminderSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const { id, cancelled } = claimReminderSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockClaim(client, id);
    const stored = readClaim(keyring, row);
    const reminder = await syncReminder(client, { ...row, reminder_cancelled: cancelled }, row.status, stored, actor, today);
    await client.query(`UPDATE coverage_claims SET reminder_cancelled = $2, reminder_task_id = $3, updated_at = now() WHERE id = $1`, [
      id,
      cancelled,
      reminder,
    ]);
    await claimChanged(
      client,
      actor,
      row.coverage_document_id,
      cancelled ? "reminder_cancelled" : "reminder_restored",
      row.status,
      reminder !== null,
    );
  });
}

export async function deleteClaim(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = await lockClaim(client, id);
    if (row.reminder_task_id) await archiveTask(client, row.reminder_task_id, actor);
    await client.query(`DELETE FROM coverage_claims WHERE id = $1`, [id]);
    await claimChanged(client, actor, row.coverage_document_id, "deleted", null, false);
    await audit(client, { actor, action: "documents.claim_deleted", target: id, details: {}, ...meta });
  });
}

export type Claim = StoredClaim & {
  id: string;
  coverageDocumentId: string;
  status: ClaimStatus;
  deadlineOn: string | null;
  reminderOn: string | null;
  reminderCancelled: boolean;
};

/** Les demandes d'une couverture (ou toutes), les plus récentes d'abord. Zone protégée : avec le trousseau. */
export async function listClaims(db: Queryable, keyring: Keyring, coverageDocumentId?: string): Promise<Claim[]> {
  const rows = (
    await db.query<ClaimRow & { reminder_on: string | null }>(
      `SELECT c.id, c.coverage_document_id, c.status, c.deadline_on::text, c.reminder_task_id, c.reminder_cancelled, c.data_enc,
              t.due_on::text AS reminder_on
         FROM coverage_claims c LEFT JOIN tasks t ON t.item_id = c.reminder_task_id
        WHERE ($1::uuid IS NULL OR c.coverage_document_id = $1)
        ORDER BY c.created_at DESC`,
      [coverageDocumentId ?? null],
    )
  ).rows;
  return rows.map((r) => ({
    ...readClaim(keyring, r),
    id: r.id,
    coverageDocumentId: r.coverage_document_id,
    status: r.status,
    deadlineOn: r.deadline_on,
    reminderOn: r.reminder_on,
    reminderCancelled: r.reminder_cancelled,
  }));
}
