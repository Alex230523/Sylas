import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { createTaskLinkedTo } from "../tasks/tasks";
import { countToCheck, emptyFields } from "./coverage-extract";
import { changed, lockRow, readRow, verifiedTerms, write } from "./coverage";
import { readHint, type StoredHint } from "./hints";

/**
 * Assurance de l'employeur (plan unique 38). Un contrat de travail qui en
 * parle donne une PROPOSITION ; Alex en fait une fiche « à confirmer », relie
 * l'annexe qui décrit les garanties (lue comme au plan 37), puis l'active.
 * Une garantie ne s'active jamais sur la seule mention de l'employeur.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export type HintView = { status: "proposed" | "accepted" | "dismissed" | "duplicate" } & StoredHint;

export async function getHint(db: Queryable, keyring: Keyring, documentId: string): Promise<HintView | null> {
  if (!z.uuid().safeParse(documentId).success) return null;
  const row = (
    await db.query<{ status: HintView["status"]; data_enc: string }>(
      `SELECT status, data_enc FROM coverage_hints WHERE document_item_id = $1`,
      [documentId],
    )
  ).rows[0];
  return row ? { status: row.status, ...readHint(keyring, documentId, row.data_enc) } : null;
}

async function lockHint(db: Queryable, keyring: Keyring, documentId: string): Promise<HintView> {
  const row = (
    await db.query<{ status: HintView["status"]; data_enc: string }>(
      `SELECT status, data_enc FROM coverage_hints WHERE document_item_id = $1 FOR UPDATE`,
      [documentId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "rien n'a été relevé dans ce document");
  return { status: row.status, ...readHint(keyring, documentId, row.data_enc) };
}

async function setHintStatus(db: Queryable, documentId: string, status: HintView["status"], annexes: number, actor: Actor): Promise<void> {
  await db.query(`UPDATE coverage_hints SET status = $2, updated_at = now() WHERE document_item_id = $1`, [documentId, status]);
  if (status === "accepted" || status === "dismissed") {
    await emitEvent(db, { type: "document.coverage_hint", actor, itemId: documentId, payload: { status, annexes } });
  }
}

/** « Proposer une couverture » : une fiche à confirmer, vide de garanties, avec les lignes du contrat qui en parlent. */
export async function acceptHint(db: Queryable, keyring: Keyring, documentId: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(documentId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const hint = await lockHint(client, keyring, documentId);
    if (hint.status === "duplicate") throw new AppError("CONFLICT", "ce fichier a déjà été déposé : ouvre l'autre exemplaire");
    if (await lockRow(client, documentId)) throw new AppError("CONFLICT", "ce document a déjà une fiche de couverture");
    await write(client, keyring, documentId, "contract", "manual", {
      fields: emptyFields(),
      pages: 0,
      illegiblePages: [],
      fileHash: hint.fileHash,
      manualReason: "contrat de travail : il mentionne une assurance, sans en donner les garanties",
      mentions: hint.mentions,
      annexesRequested: hint.annexes,
    });
    await client.query(`UPDATE document_coverages SET origin = 'employment', activation = 'pending' WHERE document_item_id = $1`, [
      documentId,
    ]);
    await setHintStatus(client, documentId, "accepted", hint.annexes.length, actor);
    await changed(client, actor, documentId, "manual", 9);
  });
}

export async function dismissHint(db: Queryable, keyring: Keyring, documentId: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(documentId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const hint = await lockHint(client, keyring, documentId);
    if (hint.status === "accepted") throw new AppError("CONFLICT", "une fiche existe déjà : supprime-la plutôt");
    await setHintStatus(client, documentId, "dismissed", hint.annexes.length, actor);
  });
}

export const annexTaskSchema = z.object({ documentId: z.uuid(), label: z.string().trim().min(1).max(120) });

/**
 * Le contrat renvoie à une annexe : une tâche « Demander … à l'employeur »,
 * créée seulement quand Alex le demande. Rien n'est envoyé à personne.
 */
export async function requestAnnexTask(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof annexTaskSchema>,
  actor: Actor,
): Promise<string> {
  const { documentId, label } = annexTaskSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    const hint = await getHint(client, keyring, documentId);
    const known = [...(row ? (readRow(keyring, row).annexesRequested ?? []) : []), ...(hint?.annexes ?? [])].some((a) => a.label === label);
    if (!known) throw new AppError("INVALID_INPUT", "cette annexe n'est pas citée par le contrat");
    const task = await createTaskLinkedTo(
      client,
      { title: `Demander « ${label} » de l'assurance à l'employeur`.slice(0, 200) },
      { itemId: documentId, relation: "follows_up" },
      actor,
    );
    return task.id;
  });
}

export const annexLinkSchema = z.object({ documentId: z.uuid(), annexDocumentId: z.uuid().nullable() });

/** Relie l'annexe (une fiche lue au plan 37) qui dit ce que couvre l'assurance de l'employeur. */
export async function linkAnnex(db: Queryable, input: z.input<typeof annexLinkSchema>, actor: Actor): Promise<void> {
  const { documentId, annexDocumentId } = annexLinkSchema.parse(input);
  await withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    if (!row) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    if (row.origin !== "employment") throw new AppError("INVALID_INPUT", "seule une couverture d'employeur se relie à une annexe");
    if (annexDocumentId) {
      const annex = (
        await client.query<{ origin: string }>(`SELECT origin FROM document_coverages WHERE document_item_id = $1`, [annexDocumentId])
      ).rows[0];
      if (!annex || annex.origin !== "document" || annexDocumentId === documentId) {
        throw new AppError("INVALID_INPUT", "l'annexe doit être une fiche de couverture lue dans son propre document");
      }
    }
    await client.query(`UPDATE document_coverages SET annex_document_id = $2, updated_at = now() WHERE document_item_id = $1`, [
      documentId,
      annexDocumentId,
    ]);
    await changed(client, actor, documentId, annexDocumentId ? "linked" : "unlinked", 0);
  });
}

export const activateSchema = z.object({
  documentId: z.uuid(),
  /** Un autre contrat de travail a une couverture active : Alex confirme que celle-ci la remplace. */
  replaceOther: z.boolean().default(false),
});

export type ActivationOutcome = { activated: true; ended: string[] };

/**
 * Active une couverture d'employeur — seulement si ses garanties sont
 * vérifiées ou saisies, dans l'annexe reliée ou dans la fiche. Un changement
 * de contrat termine l'ancienne couverture, avec l'accord d'Alex ; ses demandes
 * en cours restent suivies.
 */
export async function activateCoverage(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof activateSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<ActivationOutcome> {
  const { documentId, replaceOther } = activateSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = await lockRow(client, documentId);
    if (!row) throw new AppError("NOT_FOUND", "pas de fiche de couverture pour ce document");
    if (row.origin !== "employment") throw new AppError("INVALID_INPUT", "seule une couverture d'employeur s'active ainsi");
    if (row.activation === "active") return { activated: true, ended: [] };
    const own = readRow(keyring, row).fields;
    const annexRow = row.annex_document_id ? await lockRow(client, row.annex_document_id) : undefined;
    const terms = verifiedTerms(own, annexRow ? readRow(keyring, annexRow).fields : null);
    if (!terms.guarantees.length) {
      throw new AppError(
        "CONFLICT",
        "aucune garantie vérifiée : la mention de l'employeur ne suffit pas. Relie l'annexe et vérifie ses garanties, ou saisis-les.",
      );
    }
    const others = (
      await client.query<{ document_item_id: string }>(
        `SELECT c.document_item_id FROM document_coverages c JOIN items i ON i.id = c.document_item_id
          WHERE c.origin = 'employment' AND c.activation = 'active' AND c.document_item_id <> $1 AND i.archived_at IS NULL
          FOR UPDATE OF c`,
        [documentId],
      )
    ).rows.map((r) => r.document_item_id);
    if (others.length && !replaceOther) {
      throw new AppError("CONFLICT", "une autre couverture d'employeur est active : confirme que ce contrat la remplace");
    }
    for (const other of others) {
      await client.query(`UPDATE document_coverages SET activation = 'ended', updated_at = now() WHERE document_item_id = $1`, [other]);
      await changed(client, actor, other, "ended", 0);
    }
    await client.query(`UPDATE document_coverages SET activation = 'active', updated_at = now() WHERE document_item_id = $1`, [documentId]);
    await changed(client, actor, documentId, "activated", countToCheck(own));
    await audit(client, {
      actor,
      action: "documents.coverage_activated",
      target: documentId,
      details: { source: terms.source, replaced: others.length },
      ...meta,
    });
    return { activated: true, ended: others };
  });
}
