import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import type { Actor } from "../../lib/audit/audit";
import { isProjectContext } from "../../lib/contexts/projects";
import {
  plainText,
  signatureLogoSchema,
  signatureRunsSchema,
  SIGNATURE_MAX,
  styledRuns,
  type Run,
  type SignatureLogo,
} from "./compose-doc";
import { requireLogo } from "./logos";

/**
 * Les signatures d'Alex (Communication V7, 11.3) : par compte, une complète et une courte communes au compte, et au
 * besoin une complète et une courte propres à un projet existant. Le texte est exactement celui qu'Alex a enregistré :
 * SYLAS n'invente ni fonction, ni téléphone, ni coordonnées.
 *
 * Le choix d'une signature pour un mail (`chooseSignature`, pur) suit le compte et le projet, puis la relation et la
 * place dans le fil : complète pour un premier contact sur ce projet, courte pour la suite d'un fil où Alex a déjà
 * répondu ou avec des destinataires déjà en échange sur ce projet. Une connaissance sur un autre projet ne compte pas,
 * et le nombre d'échanges ne dit rien de la familiarité (un seul échange suffit à ne plus être un premier contact).
 * Des destinataires mêlés reçoivent la signature commune au compte, à vérifier.
 */
export type SignatureKind = "full" | "short";
export type Signature = {
  id: string;
  connectorId: string;
  contextId: string | null;
  kind: SignatureKind;
  body: string;
  runs: Run[] | null;
  logo: SignatureLogo | null;
};

export const SIGNATURE_KIND_LABEL: Record<SignatureKind, string> = { full: "Complète", short: "Courte" };

export async function listSignatures(db: Queryable, connectorId?: string): Promise<Signature[]> {
  return (
    await db.query<{
      id: string;
      connector_id: string;
      context_id: string | null;
      kind: SignatureKind;
      body: string;
      runs: Run[] | null;
      logo: SignatureLogo | null;
    }>(
      `SELECT id, connector_id, context_id, kind, body, runs, logo FROM mail_signatures
        WHERE $1::text IS NULL OR connector_id = $1 ORDER BY connector_id, context_id NULLS FIRST, kind`,
      [connectorId ?? null],
    )
  ).rows.map((r) => ({
    id: r.id,
    connectorId: r.connector_id,
    contextId: r.context_id,
    kind: r.kind,
    body: r.body,
    runs: r.runs,
    logo: r.logo,
  }));
}

export const signatureSaveInput = z.strictObject({
  connectorId: z.string().min(1).max(100),
  contextId: z.string().max(64).nullish(),
  kind: z.enum(["full", "short"]),
  body: z.string().trim().min(1, "La signature est vide.").max(SIGNATURE_MAX),
  /** Le même texte, avec ses styles (étape 13A) ; absent : un simple texte. */
  runs: signatureRunsSchema.nullish(),
  /** Le logo sous le texte (étape 17C) ; absent ou nul : pas de logo. */
  logo: signatureLogoSchema.nullish(),
});

export async function saveSignature(db: Queryable, input: z.input<typeof signatureSaveInput>, actor: Actor): Promise<Signature> {
  const data = signatureSaveInput.parse(input);
  const runs = data.runs ? styledRuns(data.runs) : null;
  if (runs && plainText(runs) !== data.body) throw new AppError("INVALID_INPUT", "Le texte et la mise en forme ne correspondent pas.");
  return withTransaction(db, async (client) => {
    const account = (
      await client.query(`SELECT 1 FROM connectors WHERE id = $1 AND kind IN ('gmail', 'outlook-graph')`, [data.connectorId])
    ).rowCount;
    if (!account) throw new AppError("INVALID_INPUT", "Ce compte de mail n'existe pas.");
    if (data.contextId) {
      const row = (
        await client.query<{ id: string; parent_id: string | null }>(
          `SELECT id, parent_id FROM contexts WHERE id = $1 AND archived_at IS NULL`,
          [data.contextId],
        )
      ).rows[0];
      if (!row || !isProjectContext(row)) throw new AppError("INVALID_INPUT", "Une signature de projet suit un projet existant.");
    }
    const logo = data.logo ?? null;
    if (logo) await requireLogo(client, logo.id);
    // Le logo quitté reste trente jours : un mail ouvert ailleurs peut encore le citer.
    await client.query(
      `UPDATE mail_logos SET used_at = now() WHERE id::text = (SELECT logo->>'id' FROM mail_signatures
         WHERE connector_id = $1 AND coalesce(context_id, '') = coalesce($2, '') AND kind = $3)`,
      [data.connectorId, data.contextId ?? null, data.kind],
    );
    const row = (
      await client.query<{ id: string }>(
        `INSERT INTO mail_signatures (connector_id, context_id, kind, body, runs, logo) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (connector_id, coalesce(context_id, ''), kind)
         DO UPDATE SET body = EXCLUDED.body, runs = EXCLUDED.runs, logo = EXCLUDED.logo, updated_at = now()
         RETURNING id`,
        [
          data.connectorId,
          data.contextId ?? null,
          data.kind,
          data.body,
          runs ? JSON.stringify(runs) : null,
          logo ? JSON.stringify(logo) : null,
        ],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "mail.signature_saved", actor, payload: { kind: data.kind, project: Boolean(data.contextId) } });
    return { id: row.id, connectorId: data.connectorId, contextId: data.contextId ?? null, kind: data.kind, body: data.body, runs, logo };
  });
}

export async function deleteSignature(db: Queryable, input: { id: string }, actor: Actor): Promise<void> {
  const id = z.uuid().parse(input.id);
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE mail_logos SET used_at = now() WHERE id::text = (SELECT logo->>'id' FROM mail_signatures WHERE id = $1)`, [
      id,
    ]);
    const result = await client.query(`DELETE FROM mail_signatures WHERE id = $1`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "Cette signature n'existe plus.");
    await emitEvent(client, { type: "mail.signature_deleted", actor, payload: {} });
  });
}

// ── Le choix (pur) ──────────────────────────────────────────────────────────────────────────

export type SignatureChoice = {
  kind: SignatureKind | "none";
  signatureId: string | null;
  body: string | null;
  runs: Run[] | null;
  logo: SignatureLogo | null;
  reason: string;
  /** Destinataires mêlés : la signature commune est proposée, Alex vérifie. */
  ambiguous: boolean;
};

/** La signature de ce genre : celle du projet s'il en a une (sauf `commonOnly`), sinon celle du compte. */
export function pickSignature(
  signatures: Signature[],
  contextId: string | null,
  kind: SignatureKind,
  commonOnly = false,
): Signature | null {
  const project = !commonOnly && contextId ? signatures.find((s) => s.contextId === contextId && s.kind === kind) : undefined;
  return project ?? signatures.find((s) => s.contextId === null && s.kind === kind) ?? null;
}

export function chooseSignature(input: {
  signatures: Signature[];
  contextId: string | null;
  compositionKind: "new" | "reply" | "forward";
  /** Alex a déjà écrit dans ce fil, depuis ce compte. */
  alreadyRepliedInThread: boolean;
  /** Pour chaque destinataire : un échange a-t-il déjà eu lieu avec lui, depuis ce compte, sur ce projet ? */
  recipients: { address: string; known: boolean }[];
}): SignatureChoice {
  const scope = input.contextId ? "ce projet" : "ce compte";
  const make = (kind: SignatureKind, reason: string, commonOnly = false, ambiguous = false): SignatureChoice => {
    // Une courte absente : la complète plutôt que rien ; une complète absente : la courte.
    const signature =
      pickSignature(input.signatures, input.contextId, kind, commonOnly) ??
      pickSignature(input.signatures, input.contextId, kind === "full" ? "short" : "full", commonOnly);
    return signature
      ? {
          kind: signature.kind,
          signatureId: signature.id,
          body: signature.body,
          runs: signature.runs,
          logo: signature.logo,
          reason,
          ambiguous,
        }
      : {
          kind: "none",
          signatureId: null,
          body: null,
          runs: null,
          logo: null,
          reason: "Aucune signature enregistrée pour ce compte (Réglages › Mails).",
          ambiguous: false,
        };
  };
  if (!input.signatures.some((s) => s.contextId === null || s.contextId === input.contextId)) return make("full", "");
  if (input.compositionKind === "reply" && input.alreadyRepliedInThread)
    return make("short", "Suite d'un fil où tu as déjà répondu : signature courte.");
  if (!input.recipients.length) return make("full", "Pas encore de destinataire : signature complète.");
  const known = input.recipients.filter((r) => r.known).length;
  if (known === input.recipients.length)
    return make(
      "short",
      `Échanges déjà en cours avec ${known > 1 ? "ces destinataires" : "ce destinataire"} sur ${scope} : signature courte.`,
    );
  if (known === 0) return make("full", `Premier contact sur ${scope} : signature complète.`);
  return make("full", "Destinataires mêlés (déjà en contact et nouveaux) : signature complète du compte, à vérifier.", true, true);
}

export const signatureQuery = z.strictObject({
  connectorId: z.string().min(1).max(100),
  contextId: z.string().max(64).nullish(),
  addresses: z.array(z.email().max(320)).max(50).default([]),
  draftId: z.uuid().nullish(),
});

/** Le choix pour une fenêtre de rédaction : ce que la base sait du compte, du projet, du fil et des destinataires. */
export async function suggestSignature(
  db: Queryable,
  input: z.input<typeof signatureQuery>,
): Promise<{ choice: SignatureChoice; options: Signature[] }> {
  const data = signatureQuery.parse(input);
  const signatures = (await listSignatures(db, data.connectorId)).filter(
    (s) => s.contextId === null || s.contextId === (data.contextId ?? null),
  );
  let compositionKind: "new" | "reply" | "forward" = "new";
  let alreadyRepliedInThread = false;
  if (data.draftId) {
    const draft = (
      await db.query<{
        kind: string;
        forward_of: string | null;
        thread_id: string | null;
        connector_id: string | null;
        address: string | null;
      }>(
        `SELECT d.kind, d.forward_of, m.thread_id, m.connector_id, c.config->>'address' AS address
           FROM mail_drafts d LEFT JOIN mail_messages m ON m.item_id = d.mail_item_id LEFT JOIN connectors c ON c.id = m.connector_id
          WHERE d.id = $1`,
        [data.draftId],
      )
    ).rows[0];
    if (draft) {
      compositionKind = draft.kind === "reply" ? "reply" : draft.forward_of ? "forward" : "new";
      if (draft.kind === "reply" && draft.thread_id && draft.address)
        alreadyRepliedInThread = Boolean(
          (
            await db.query(
              `SELECT 1 FROM mail_messages WHERE connector_id = $1 AND thread_id = $2 AND (folder = 'sent' OR lower(from_address) = lower($3)) LIMIT 1`,
              [draft.connector_id, draft.thread_id, draft.address],
            )
          ).rowCount,
        );
    }
  }
  const addresses = [...new Set(data.addresses.map((a) => a.toLowerCase()))];
  const known = new Set(
    addresses.length
      ? (
          await db.query<{ address: string }>(
            `SELECT DISTINCT a.address FROM unnest($1::text[]) AS a(address)
              WHERE EXISTS (
                SELECT 1 FROM mail_messages m JOIN items i ON i.id = m.item_id
                 WHERE m.connector_id = $2 AND ($3::text IS NULL OR i.context_id = $3)
                   AND (lower(m.from_address) = a.address
                        OR EXISTS (SELECT 1 FROM jsonb_array_elements(m.to_addresses || m.cc_addresses) t WHERE lower(t->>'address') = a.address)))`,
            [addresses, data.connectorId, data.contextId ?? null],
          )
        ).rows.map((r) => r.address)
      : [],
  );
  return {
    choice: chooseSignature({
      signatures,
      contextId: data.contextId ?? null,
      compositionKind,
      alreadyRepliedInThread,
      recipients: addresses.map((address) => ({ address, known: known.has(address) })),
    }),
    options: signatures,
  };
}
