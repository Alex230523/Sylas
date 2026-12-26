import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isProjectContext } from "../../lib/contexts/projects";
import {
  checkDoc,
  composeDocSchema,
  DOC_VERSION,
  renderText,
  signatureLogoSchema,
  signatureRunsSchema,
  type ComposeDoc,
  type Run,
  type SignatureLogo,
} from "./compose-doc";
import { requireLogo } from "./logos";
import { forwardQuote, forwardSubject, newMessageId, quoteOriginal, replySubject } from "./mime";
import { sendFormatOf, textOnlyLosses, type SendFormat } from "./send-format";
import { deleteVersions, recordVersion } from "./draft-versions";
import {
  attachmentLimits,
  checkLimits,
  listDraftAttachments,
  referenceOriginalAttachments,
  type DraftAttachment,
} from "./draft-attachments";
import type { MailAddress, MailAttachment } from "./message";

/**
 * Les mails rédigés dans SYLAS (Communication V7, M11) : un brouillon par fenêtre de rédaction, avec son
 * identifiant, ses destinataires, son compte, son projet et son document structuré. Chaque sauvegarde porte la
 * révision qu'elle modifie : une sauvegarde venue d'une révision dépassée (une autre fenêtre) est refusée plutôt
 * que d'écraser. Rien ne part tant qu'Alex ne clique pas « Envoyer », et un même brouillon ne part qu'une fois.
 *
 * Trois sortes (07B) : un nouveau mail ; une réponse (le brouillon `reply` de son mail, un seul ouvert, envoyé du
 * compte qui a reçu le mail, dans le fil) ; un transfert (un nouveau mail qui garde le mail transféré). La citation
 * d'une réponse ou d'un transfert est protégée : elle ne passe pas par l'éditeur, et l'aperçu montre celle qui part.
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
  /** « Suivre la réponse » : une réponse ou un nouveau mail, jamais un transfert (étape 10A). */
  followUp: z.boolean().default(false),
  /** La signature de ce mail (07C) ; absente : celle déjà enregistrée reste. */
  signature: z
    .strictObject({
      choice: z.enum(["auto", "full", "short", "none"]),
      signatureId: z.uuid().nullable(),
      body: z.string().max(2000).nullable(),
      runs: signatureRunsSchema.nullable().default(null),
      logo: signatureLogoSchema.nullable().default(null),
      edited: z.boolean(),
      reason: z.string().max(300).nullable(),
    })
    .optional(),
});

export type CompositionSignature = NonNullable<z.infer<typeof compositionSaveInput>["signature"]>;

export type CompositionKind = "new" | "reply" | "forward";

/** Le mail d'origine d'une réponse ou d'un transfert, et la citation protégée qui partira sous le texte d'Alex. */
export type CompositionOriginal = {
  mailItemId: string;
  from: MailAddress | null;
  subject: string;
  date: Date | null;
  quote: string;
  /** Le texte du mail d'origine (contrôles locaux : montants), jamais envoyé ailleurs. */
  text: string;
  /** Pièces jointes du mail d'origine : un transfert ne les reprend pas encore, l'écran le dit. */
  attachments: number;
};

export type Composition = {
  id: string;
  kind: CompositionKind;
  replyAll: boolean;
  followUp: boolean;
  aiGenerated: boolean;
  original: CompositionOriginal | null;
  /** La voie d'envoi du compte : « text » = la version texte seule part (aperçu dégradé, accord explicite). */
  sendFormat: SendFormat;
  /** Pièces jointes et images du texte (07B), et ce que le compte accepte. */
  attachments: DraftAttachment[];
  attachmentLimit: string;
  /** La signature de ce mail : choisie par SYLAS (« auto ») ou par Alex, retouchée ou non (07C). */
  signature: CompositionSignature;
  /** L'enregistrement venait d'une révision dépassée : rien n'a été écrasé, la variante est dans les versions. */
  conflict?: boolean;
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
  kind: "new" | "reply";
  mail_item_id: string | null;
  forward_of: string | null;
  reply_all: boolean;
  follow_up: boolean;
  ai_generated: boolean;
  status: Composition["status"];
  revision: number;
  connector_id: string;
  connector_kind: string;
  connector_config: { sendFormat?: unknown } | null;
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
  signature_choice: CompositionSignature["choice"];
  signature_id: string | null;
  signature_body: string | null;
  signature_runs: Run[] | null;
  signature_logo: SignatureLogo | null;
  signature_edited: boolean;
  signature_reason: string | null;
  o_item_id: string | null;
  o_from_address: string | null;
  o_from_name: string | null;
  o_to: MailAddress[] | null;
  o_cc: MailAddress[] | null;
  o_subject: string | null;
  o_sent_at: Date | null;
  o_body_text: string | null;
  o_snippet: string | null;
  o_attachments: unknown[] | null;
};

// Le mail d'origine : celui auquel on répond, ou celui qu'on transfère. Le compte d'une réponse est celui qui a
// reçu le mail (une ancienne réponse n'a pas de `connector_id`).
const SELECT = `SELECT d.id, d.kind, d.mail_item_id, d.forward_of, d.reply_all, d.follow_up, d.ai_generated, d.status, d.revision,
       c.id AS connector_id, c.kind AS connector_kind, c.config AS connector_config, c.config->>'address' AS account_address,
       d.to_addresses, d.cc_addresses, d.bcc_addresses, d.subject, d.document, d.body, d.context_id, d.updated_at, d.sent_at,
       d.last_error, d.signature_choice, d.signature_id, d.signature_body, d.signature_runs, d.signature_logo, d.signature_edited, d.signature_reason, o.item_id AS o_item_id, o.from_address AS o_from_address, o.from_name AS o_from_name, o.to_addresses AS o_to,
       o.cc_addresses AS o_cc, o.subject AS o_subject, coalesce(o.sent_at, o.received_at) AS o_sent_at, o.body_text AS o_body_text,
       o.snippet AS o_snippet, o.attachments AS o_attachments
  FROM mail_drafts d
  LEFT JOIN mail_messages o ON o.item_id = coalesce(d.mail_item_id, d.forward_of)
  JOIN connectors c ON c.id = coalesce(d.connector_id, o.connector_id)`;

function originalOf(r: Row): CompositionOriginal | null {
  if (!r.o_item_id) return null;
  const from = r.o_from_address ? { name: r.o_from_name, address: r.o_from_address } : null;
  const text = r.o_body_text ?? r.o_snippet ?? "";
  const quote =
    r.kind === "reply"
      ? quoteOriginal({ from, sentAt: r.o_sent_at, bodyText: r.o_body_text })
      : forwardQuote({ from, to: r.o_to ?? [], cc: r.o_cc ?? [], sentAt: r.o_sent_at, subject: r.o_subject ?? "", bodyText: text });
  return {
    mailItemId: r.o_item_id,
    from,
    subject: r.o_subject ?? "",
    date: r.o_sent_at,
    quote,
    text,
    attachments: r.o_attachments?.length ?? 0,
  };
}

const toComposition = (r: Row, attachments: DraftAttachment[] = []): Composition => ({
  id: r.id,
  kind: r.kind === "reply" ? "reply" : r.forward_of ? "forward" : "new",
  replyAll: r.reply_all,
  followUp: r.follow_up,
  aiGenerated: r.ai_generated,
  original: originalOf(r),
  sendFormat: sendFormatOf(r.connector_kind, r.connector_config),
  attachments,
  attachmentLimit: attachmentLimits(r.connector_kind).label,
  signature: {
    choice: r.signature_choice,
    signatureId: r.signature_id,
    body: r.signature_body,
    runs: r.signature_runs,
    logo: r.signature_logo,
    edited: r.signature_edited,
    reason: r.signature_reason,
  },
  status: r.status,
  revision: r.revision,
  connectorId: r.connector_id,
  accountAddress: r.account_address,
  to: r.to_addresses,
  cc: r.cc_addresses,
  bcc: r.bcc_addresses,
  subject: r.subject,
  // Un document d'une version précédente se lit sans perte (montée de version à la lecture) ; une réponse écrite
  // en texte (ancienne zone de réponse, brouillon proposé par l'IA) devient un paragraphe par bloc de lignes.
  document: r.document ? composeDocSchema.parse(r.document) : docFromBody(r.body),
  contextId: r.context_id,
  updatedAt: r.updated_at,
  sentAt: r.sent_at,
  lastError: r.last_error,
});

function docFromBody(body: string): ComposeDoc {
  const parts = body.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return { v: DOC_VERSION, blocks: parts.map((p, i) => ({ id: `p-${i + 1}`, type: "paragraph" as const, runs: p ? [{ text: p }] : [] })) };
}

export async function getComposition(db: Queryable, id: string): Promise<Composition | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE d.id = $1`, [id])).rows[0];
  return row ? toComposition(row, await listDraftAttachments(db, id)) : null;
}

/** Les nouveaux mails et transferts ouverts (à reprendre), les plus récents d'abord. Les réponses vivent avec leur mail. */
export async function listCompositions(db: Queryable, limit = 50): Promise<Composition[]> {
  return (
    await db.query<Row>(
      `${SELECT} WHERE d.kind = 'new' AND d.status IN ('draft', 'queued', 'failed') ORDER BY d.updated_at DESC LIMIT $1`,
      [limit],
    )
  ).rows.map((r) => toComposition(r));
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
    const sig = data.signature;
    if (sig?.logo) await requireLogo(client, sig.logo.id);
    const logo = sig?.logo ? JSON.stringify(sig.logo) : null;
    const content = {
      subject: data.subject,
      document: data.document,
      signatureBody: sig && sig.choice !== "none" ? sig.body : null,
      signatureRuns: sig && sig.choice !== "none" ? sig.runs : null,
    };
    let id: string;
    if (!data.id) {
      id = (
        await client.query<{ id: string }>(
          `INSERT INTO mail_drafts (kind, connector_id, to_addresses, cc_addresses, bcc_addresses, subject, document, body, context_id,
                                    edited_by_owner, message_id_header, revision, signature_choice, signature_id, signature_body,
                                    signature_edited, signature_reason, follow_up, signature_runs, signature_logo)
           VALUES ('new', $1, $2, $3, $4, $5, $6, $7, $8, true, $9, 1, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
          [
            ...values,
            newMessageId(from),
            sig?.choice ?? "auto",
            sig?.signatureId ?? null,
            sig?.body ?? null,
            sig?.edited ?? false,
            sig?.reason ?? null,
            data.followUp,
            sig?.runs ? JSON.stringify(sig.runs) : null,
            logo,
          ],
        )
      ).rows[0]!.id;
    } else {
      const current = (
        await client.query<{
          status: string;
          revision: number;
          kind: string;
          account: string;
          signature_body: string | null;
          signature_runs: Run[] | null;
        }>(
          `SELECT d.status, d.revision, d.kind, coalesce(d.connector_id, m.connector_id) AS account, d.signature_body, d.signature_runs
             FROM mail_drafts d LEFT JOIN mail_messages m ON m.item_id = d.mail_item_id WHERE d.id = $1 FOR UPDATE OF d`,
          [data.id],
        )
      ).rows[0];
      if (!current || current.status === "discarded" || current.status === "sent")
        throw new AppError("NOT_FOUND", "Ce brouillon n'existe plus.");
      if (current.status === "queued") throw new AppError("CONFLICT", "Ce mail est déjà en cours d'envoi.");
      if (current.revision !== data.revision) {
        // Deux fenêtres : rien n'est écrasé, mais la variante de celle-ci est gardée dans les versions, pour comparer.
        await recordVersion(
          client,
          data.id,
          "conflict",
          sig ? content : { ...content, signatureBody: current.signature_body, signatureRuns: current.signature_runs },
          "Variante d'une autre fenêtre (non enregistrée)",
        );
        return { ...(await getComposition(client, data.id))!, conflict: true };
      }
      // Une réponse reste dans le fil du compte qui a reçu le mail : changer de compte en ferait un autre mail.
      if (current.kind === "reply" && current.account !== data.connectorId)
        throw new AppError("INVALID_INPUT", "Une réponse part du compte qui a reçu le mail.");
      await client.query(
        `UPDATE mail_drafts SET connector_id = $2, to_addresses = $3, cc_addresses = $4, bcc_addresses = $5, subject = $6, document = $7,
                body = $8, context_id = $9, follow_up = (forward_of IS NULL AND $10), edited_by_owner = true, revision = revision + 1,
                status = 'draft', last_error = NULL
          WHERE id = $1`,
        [data.id, ...values, data.followUp],
      );
      if (sig)
        await client.query(
          `UPDATE mail_drafts SET signature_choice = $2, signature_id = $3, signature_body = $4, signature_edited = $5, signature_reason = $6,
                  signature_runs = $7, signature_logo = $8
            WHERE id = $1`,
          [data.id, sig.choice, sig.signatureId, sig.body, sig.edited, sig.reason, sig.runs ? JSON.stringify(sig.runs) : null, logo],
        );
      else Object.assign(content, { signatureBody: current.signature_body, signatureRuns: current.signature_runs });
      id = data.id;
    }
    await recordVersion(client, id, "manual", content);
    await emitEvent(client, {
      type: "mail.composition_saved",
      actor,
      payload: { blocks: data.document.blocks.length, buttons: data.document.blocks.filter((b) => b.type === "button").length },
    });
    return (await getComposition(client, id))!;
  });
}

// ── Répondre, répondre à tous, transférer (07B) ────────────────────────────────────────────────────────

export const compositionStartInput = z.strictObject({
  mailItemId: z.uuid(),
  mode: z.enum(["reply", "reply_all", "forward"]),
});

const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Destinataires d'une réponse : « Répondre à » s'il existe, sinon l'expéditeur ; à tous : les autres en copie, sans soi. */
export function replyRecipients(
  original: { from: MailAddress | null; replyTo: MailAddress[]; to: MailAddress[]; cc: MailAddress[] },
  own: string,
  all: boolean,
): { to: MailAddress[]; cc: MailAddress[] } {
  const to = original.replyTo.length ? original.replyTo : original.from ? [original.from] : [];
  if (!all) return { to, cc: [] };
  const cc: MailAddress[] = [];
  for (const a of [...original.to, ...original.cc]) {
    if (sameAddress(a.address, own) || [...to, ...cc].some((x) => sameAddress(x.address, a.address))) continue;
    cc.push(a);
  }
  return { to, cc };
}

/**
 * Ouvrir une réponse ou un transfert dans la fenêtre de rédaction. Une réponse reprend le brouillon ouvert de son mail
 * s'il existe (un seul par mail, ses destinataires ne sont pas écrasés) ; un transfert est toujours un brouillon neuf.
 */
export async function startComposition(db: Queryable, input: z.input<typeof compositionStartInput>, actor: Actor): Promise<Composition> {
  const data = compositionStartInput.parse(input);
  return withTransaction(db, async (client) => {
    const original = (
      await client.query<{
        connector_id: string;
        address: string;
        from_address: string | null;
        from_name: string | null;
        reply_to: MailAddress[];
        to_addresses: MailAddress[];
        cc_addresses: MailAddress[];
        subject: string;
        context_id: string | null;
        attachments: MailAttachment[];
      }>(
        `SELECT m.connector_id, c.config->>'address' AS address, m.from_address, m.from_name, m.reply_to, m.to_addresses, m.cc_addresses,
                m.subject, i.context_id, m.attachments
           FROM mail_messages m JOIN items i ON i.id = m.item_id JOIN connectors c ON c.id = m.connector_id
          WHERE m.item_id = $1 AND i.archived_at IS NULL`,
        [data.mailItemId],
      )
    ).rows[0];
    if (!original) throw new AppError("NOT_FOUND", "Ce mail n'existe plus.");
    const contextId = await checkContext(client, original.context_id).catch(() => null);
    let id: string;
    if (data.mode === "forward") {
      id = (
        await client.query<{ id: string }>(
          `INSERT INTO mail_drafts (kind, connector_id, forward_of, to_addresses, subject, document, body, context_id, message_id_header, revision,
                                    signature_choice)
           VALUES ('new', $1, $2, '[]', $3, $4, '', $5, $6, 1, 'auto') RETURNING id`,
          [
            original.connector_id,
            data.mailItemId,
            forwardSubject(original.subject),
            JSON.stringify({ v: DOC_VERSION, blocks: [{ id: "p-1", type: "paragraph", runs: [] }] }),
            contextId,
            newMessageId(original.address),
          ],
        )
      ).rows[0]!.id;
      // Les pièces du mail transféré suivent, par référence (relues chez le fournisseur à l'envoi, retirables).
      await referenceOriginalAttachments(client, id, data.mailItemId, original.attachments);
    } else {
      const open = (
        await client.query<{ id: string; status: string; connector_id: string | null }>(
          `SELECT id, status, connector_id FROM mail_drafts WHERE mail_item_id = $1 AND status IN ('draft', 'queued', 'failed') FOR UPDATE`,
          [data.mailItemId],
        )
      ).rows[0];
      if (open?.status === "queued") throw new AppError("CONFLICT", "La réponse à ce mail est déjà en cours d'envoi.");
      if (open) {
        id = open.id;
        if (!open.connector_id) await client.query(`UPDATE mail_drafts SET connector_id = $2 WHERE id = $1`, [id, original.connector_id]);
      } else {
        const from = original.from_address ? { name: original.from_name, address: original.from_address } : null;
        // Répondre à son propre envoi (une relance) écrit à ses destinataires, pas à soi-même.
        const mine = from && sameAddress(from.address, original.address);
        const recipients = mine
          ? { to: original.to_addresses, cc: data.mode === "reply_all" ? original.cc_addresses : [] }
          : replyRecipients(
              { from, replyTo: original.reply_to, to: original.to_addresses, cc: original.cc_addresses },
              original.address,
              data.mode === "reply_all",
            );
        id = (
          await client.query<{ id: string }>(
            `INSERT INTO mail_drafts (kind, mail_item_id, connector_id, reply_all, to_addresses, cc_addresses, subject, document, body,
                                      context_id, message_id_header, revision, signature_choice)
             VALUES ('reply', $1, $2, $3, $4, $5, $6, $7, '', $8, $9, 1, 'auto') RETURNING id`,
            [
              data.mailItemId,
              original.connector_id,
              data.mode === "reply_all",
              JSON.stringify(recipients.to),
              JSON.stringify(recipients.cc),
              replySubject(original.subject),
              JSON.stringify({ v: DOC_VERSION, blocks: [{ id: "p-1", type: "paragraph", runs: [] }] }),
              contextId,
              newMessageId(original.address),
            ],
          )
        ).rows[0]!.id;
      }
    }
    await emitEvent(client, { type: "mail.composition_started", actor, itemId: data.mailItemId, payload: { mode: data.mode } });
    return (await getComposition(client, id))!;
  });
}

export const compositionSendInput = z.strictObject({
  id: z.uuid(),
  revision: z.number().int().min(1),
  /** Le compte n'envoie que du texte : Alex a vu l'aperçu dégradé et accepte de continuer. */
  acceptTextOnly: z.boolean().default(false),
});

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
    const row = (await client.query<Row>(`${SELECT} WHERE d.id = $1 FOR UPDATE OF d`, [data.id])).rows[0];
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
    // Les pièces tiennent dans la voie de ce compte (il a pu changer depuis le dépôt), et chaque image citée existe.
    const attachments = await listDraftAttachments(client, data.id);
    const tooBig = checkLimits(row.connector_kind, attachments);
    if (tooBig) throw new AppError("INVALID_INPUT", tooBig);
    const inline = new Set(attachments.filter((a) => a.inline).map((a) => a.id));
    if (composition.document.blocks.some((b) => b.type === "image" && !inline.has(b.attachmentId)))
      throw new AppError("INVALID_INPUT", "Une image du texte n'est plus disponible : retire-la ou insère-la à nouveau.");
    // Jamais de mise en forme perdue en silence : un compte texte seul demande l'accord d'Alex.
    if (composition.sendFormat === "text" && textOnlyLosses(composition.document).length && !data.acceptTextOnly)
      throw new AppError(
        "CONFLICT",
        "Ce compte n'envoie que du texte : regarde l'aperçu en texte seul, puis confirme ou change de compte.",
      );
    await client.query(`UPDATE mail_drafts SET status = 'queued', queued_at = now(), last_error = NULL WHERE id = $1`, [data.id]);
    await client.query(`INSERT INTO mail_outbox (connector_id, operation, draft_id, mail_item_id) VALUES ($1, 'send', $2, $3)`, [
      row.connector_id,
      data.id,
      row.kind === "reply" ? row.mail_item_id : null,
    ]);
    await emitEvent(client, {
      type: "mail.composition_queued",
      actor,
      itemId: row.kind === "reply" ? row.mail_item_id : null,
      payload: { connectorId: row.connector_id },
    });
    // Ni destinataires, ni objet, ni texte dans l'audit : seulement le fait.
    await audit(client, {
      actor,
      action: "mail.composition_queued",
      target: data.id,
      details: {
        connectorId: row.connector_id,
        kind: composition.kind,
        recipients: composition.to.length + composition.cc.length + composition.bcc.length,
        buttons: composition.document.blocks.filter((b) => b.type === "button").length,
        attachments: attachments.filter((a) => !a.inline).length,
        images: composition.document.blocks.filter((b) => b.type === "image").length,
        ...(composition.sendFormat === "text" ? { textOnly: true } : {}),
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
    const result = await client.query(`UPDATE mail_drafts SET status = 'discarded' WHERE id = $1 AND status IN ('draft', 'failed')`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "Ce brouillon ne peut plus être supprimé.");
    // Un brouillon supprimé n'a plus besoin de ses fichiers.
    await client.query(`DELETE FROM mail_draft_attachments WHERE draft_id = $1`, [id]);
    await deleteVersions(client, id);
    await emitEvent(client, { type: "mail.composition_discarded", actor, payload: {} });
  });
}

/** Un identifiant de bloc stable et lisible. */
export const newBlockId = () => `b-${randomUUID().slice(0, 8)}`;
