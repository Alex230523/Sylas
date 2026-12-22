import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isProjectContext } from "../../lib/contexts/projects";
import { checkDoc, composeDocSchema, DOC_VERSION, renderText, type ComposeDoc } from "./compose-doc";
import { newMessageId } from "./mime";
import type { MailAddress } from "./message";

/**
 * Les nouveaux mails rédigés dans SYLAS (Communication V7, M11) : un brouillon par fenêtre de rédaction, avec son
 * identifiant, ses destinataires, son compte, son projet et son document structuré. Chaque sauvegarde porte la
 * révision qu'elle modifie : une sauvegarde venue d'une révision dépassée (une autre fenêtre) est refusée plutôt
 * que d'écraser. Rien ne part tant qu'Alex ne clique pas « Envoyer », et un même brouillon ne part qu'une fois.
 */
const address = z.strictObject({ name: z.string().trim().max(200).nullable().default(null), address: z.email().max(320) });

export const compositionSaveInput = z.strictObject({
  /** Absent : une nouvelle rédaction. */
  id: z.uuid().optional(),
  /** La révision que la fenêtre a sous les yeux (0 pour une nouvelle rédaction). */
  revision: z.number().int().min(0).default(0),
  connectorId: z.string().min(1).max(100),
  to: z.array(address).max(50).default([]),
  cc: z.array(address).max(50).default([]),
  bcc: z.array(address).max(50).default([]),
  subject: z.string().max(500).default(""),
  document: composeDocSchema,
  contextId: z.string().max(64).nullish(),
});

export type Composition = {
  id: string;
  status: "draft" | "queued" | "sent" | "failed" | "discarded";
  revision: number;
  connectorId: string;
  accountAddress: string;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  document: ComposeDoc;
  contextId: string | null;
  updatedAt: Date;
  sentAt: Date | null;
  lastError: string | null;
};

type Row = {
  id: string;
  status: Composition["status"];
  revision: number;
  connector_id: string;
  account_address: string;
  to_addresses: MailAddress[];
  cc_addresses: MailAddress[];
  bcc_addresses: MailAddress[];
  subject: string;
  document: ComposeDoc | null;
  body: string;
  context_id: string | null;
  updated_at: Date;
  sent_at: Date | null;
  last_error: string | null;
};

const SELECT = `SELECT d.id, d.status, d.revision, d.connector_id, c.config->>'address' AS account_address, d.to_addresses, d.cc_addresses,
       d.bcc_addresses, d.subject, d.document, d.body, d.context_id, d.updated_at, d.sent_at, d.last_error
  FROM mail_drafts d JOIN connectors c ON c.id = d.connector_id`;

const toComposition = (r: Row): Composition => ({
  id: r.id,
  status: r.status,
  revision: r.revision,
  connectorId: r.connector_id,
  accountAddress: r.account_address,
  to: r.to_addresses,
  cc: r.cc_addresses,
  bcc: r.bcc_addresses,
  subject: r.subject,
  // Un document d'une version précédente se lit sans perte (montée de version à la lecture).
  document: r.document
    ? composeDocSchema.parse(r.document)
    : { v: DOC_VERSION, blocks: [{ id: "p-1", type: "paragraph", runs: [{ text: r.body }] }] },
  contextId: r.context_id,
  updatedAt: r.updated_at,
  sentAt: r.sent_at,
  lastError: r.last_error,
});

export async function getComposition(db: Queryable, id: string): Promise<Composition | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE d.id = $1 AND d.kind = 'new'`, [id])).rows[0];
  return row ? toComposition(row) : null;
}

/** Les rédactions ouvertes (à reprendre), les plus récentes d'abord. */
export async function listCompositions(db: Queryable, limit = 50): Promise<Composition[]> {
  return (
    await db.query<Row>(
      `${SELECT} WHERE d.kind = 'new' AND d.status IN ('draft', 'queued', 'failed') ORDER BY d.updated_at DESC LIMIT $1`,
      [limit],
    )
  ).rows.map(toComposition);
}

async function accountAddress(db: Queryable, connectorId: string): Promise<string> {
  const row = (
    await db.query<{ address: string | null }>(
      `SELECT config->>'address' AS address FROM connectors WHERE id = $1 AND kind IN ('gmail', 'outlook-graph')`,
      [connectorId],
    )
  ).rows[0];
  if (!row?.address) throw new AppError("INVALID_INPUT", "Ce compte de mail n'existe pas.");
  return row.address;
}

async function checkContext(db: Queryable, contextId: string | null | undefined): Promise<string | null> {
  if (!contextId) return null;
  const row = (
    await db.query<{ id: string; parent_id: string | null }>(`SELECT id, parent_id FROM contexts WHERE id = $1 AND archived_at IS NULL`, [
      contextId,
    ])
  ).rows[0];
  if (!row || !isProjectContext(row)) throw new AppError("INVALID_INPUT", "Ce projet n'existe pas.");
  return row.id;
}

/** Enregistrer une rédaction (création ou mise à jour). Aucune vérification d'envoi ici : on enregistre l'état. */
export async function saveComposition(db: Queryable, input: z.input<typeof compositionSaveInput>, actor: Actor): Promise<Composition> {
  const data = compositionSaveInput.parse(input);
  return withTransaction(db, async (client) => {
    const from = await accountAddress(client, data.connectorId);
    const contextId = await checkContext(client, data.contextId);
    const values = [
      data.connectorId,
      JSON.stringify(data.to),
      JSON.stringify(data.cc),
      JSON.stringify(data.bcc),
      data.subject,
      JSON.stringify(data.document),
      renderText(data.document),
      contextId,
    ];
    let id: string;
    if (!data.id) {
      id = (
        await client.query<{ id: string }>(
          `INSERT INTO mail_drafts (kind, connector_id, to_addresses, cc_addresses, bcc_addresses, subject, document, body, context_id,
                                    edited_by_owner, message_id_header, revision)
           VALUES ('new', $1, $2, $3, $4, $5, $6, $7, $8, true, $9, 1) RETURNING id`,
          [...values, newMessageId(from)],
        )
      ).rows[0]!.id;
    } else {
      const current = (
        await client.query<{ status: string; revision: number }>(
          `SELECT status, revision FROM mail_drafts WHERE id = $1 AND kind = 'new' FOR UPDATE`,
          [data.id],
        )
      ).rows[0];
      if (!current || current.status === "discarded" || current.status === "sent")
        throw new AppError("NOT_FOUND", "Ce brouillon n'existe plus.");
      if (current.status === "queued") throw new AppError("CONFLICT", "Ce mail est déjà en cours d'envoi.");
      if (current.revision !== data.revision)
        throw new AppError("CONFLICT", "Ce brouillon a été modifié dans une autre fenêtre : recharge-le avant de continuer.");
      await client.query(
        `UPDATE mail_drafts SET connector_id = $2, to_addresses = $3, cc_addresses = $4, bcc_addresses = $5, subject = $6, document = $7,
                body = $8, context_id = $9, revision = revision + 1, status = 'draft', last_error = NULL
          WHERE id = $1`,
        [data.id, ...values],
      );
      id = data.id;
    }
    await emitEvent(client, {
      type: "mail.composition_saved",
      actor,
      payload: { blocks: data.document.blocks.length, buttons: data.document.blocks.filter((b) => b.type === "button").length },
    });
    return (await getComposition(client, id))!;
  });
}

export const compositionSendInput = z.strictObject({ id: z.uuid(), revision: z.number().int().min(1) });

/**
 * « Envoyer » : la révision affichée part dans la boîte d'envoi du compte. Un second clic (double clic, réseau
 * perdu puis renvoyé) sur un brouillon déjà parti n'ajoute rien : un bouton d'envoi n'exécute qu'un envoi.
 */
export async function sendComposition(
  db: Queryable,
  input: z.input<typeof compositionSendInput>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<{ status: "queued"; alreadyQueued: boolean }> {
  const data = compositionSendInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = (await client.query<Row & { kind: string }>(`${SELECT} WHERE d.id = $1 AND d.kind = 'new' FOR UPDATE OF d`, [data.id]))
      .rows[0];
    if (!row || row.status === "discarded") throw new AppError("NOT_FOUND", "Ce brouillon n'existe plus.");
    if (row.status === "queued" || row.status === "sent") return { status: "queued" as const, alreadyQueued: true };
    if (row.revision !== data.revision)
      throw new AppError("CONFLICT", "Ce brouillon a changé depuis l'affichage : vérifie-le puis envoie à nouveau.");
    const composition = toComposition(row);
    if (composition.to.length + composition.cc.length + composition.bcc.length === 0)
      throw new AppError("INVALID_INPUT", "Ajoute au moins un destinataire.");
    if (!renderText(composition.document).trim()) throw new AppError("INVALID_INPUT", "Le message est vide.");
    // Les destinations des boutons sont revérifiées à l'envoi, pas seulement à l'insertion.
    const errors = checkDoc(composition.document).filter((i) => i.level === "error");
    if (errors.length) throw new AppError("INVALID_INPUT", errors.map((e) => e.message).join(" "));
    await client.query(`UPDATE mail_drafts SET status = 'queued', queued_at = now(), last_error = NULL WHERE id = $1`, [data.id]);
    await client.query(`INSERT INTO mail_outbox (connector_id, operation, draft_id) VALUES ($1, 'send', $2)`, [row.connector_id, data.id]);
    await emitEvent(client, { type: "mail.composition_queued", actor, payload: { connectorId: row.connector_id } });
    // Ni destinataires, ni objet, ni texte dans l'audit : seulement le fait.
    await audit(client, {
      actor,
      action: "mail.composition_queued",
      target: data.id,
      details: {
        connectorId: row.connector_id,
        recipients: composition.to.length + composition.cc.length + composition.bcc.length,
        buttons: composition.document.blocks.filter((b) => b.type === "button").length,
      },
      ...meta,
    });
    return { status: "queued" as const, alreadyQueued: false };
  });
}

/** Supprimer un brouillon (à distinguer de « fermer en conservant », qui ne touche à rien). */
export async function discardComposition(db: Queryable, input: { id: string }, actor: Actor): Promise<void> {
  const id = z.uuid().parse(input.id);
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE mail_drafts SET status = 'discarded' WHERE id = $1 AND kind = 'new' AND status IN ('draft', 'failed')`,
      [id],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "Ce brouillon ne peut plus être supprimé.");
    await emitEvent(client, { type: "mail.composition_discarded", actor, payload: {} });
  });
}

/** Un identifiant de bloc stable et lisible. */
export const newBlockId = () => `b-${randomUUID().slice(0, 8)}`;
