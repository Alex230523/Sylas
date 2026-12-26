import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import type { Logger } from "../../lib/logger";
import { notify } from "../../lib/notifications/notifications";
import { forwardQuote, quoteOriginal, type MimeAttachment } from "./mime";
import { sendFormatOf } from "./send-format";
import { outgoingAttachments, type OutgoingAttachment } from "./draft-attachments";
import { readLogo } from "./logos";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { composeDocSchema, inlineCid, logoCid, renderHtml, renderText, type Run, type SignatureLogo } from "./compose-doc";
import type { MailAddress } from "./message";

/**
 * Boîte d'envoi des mails (ADR 0018) : réponses validées par Alex, rangement
 * dans les archives du fournisseur, « lu ». Traitée par l'étape `push` du
 * connecteur du compte, sous le même verrou que sa synchronisation.
 *
 * Un envoi n'est pas idempotent : après une réponse perdue, on vérifie chez le
 * fournisseur que le mail n'est pas déjà parti (Message-ID chez Gmail,
 * brouillon disparu chez Outlook) AVANT de renvoyer. Nouveaux essais à 1, 5,
 * 15, 60 puis 240 minutes ; ensuite « échec », une notification, et le
 * bouton « Réessayer ».
 */
export const MAX_SEND_ATTEMPTS = 5;

/** Les opérations de lecture et d'étoile (V7 M7) : chacune a son inverse, qui annule l'autre en attente. */
export type MailFlagOperation = "mark_read" | "mark_unread" | "star" | "unstar";
/** Les déplacements (V7 M7) : le dossier local suit le geste tout de suite, le fournisseur après le délai d'annulation. */
export type MailMoveOperation = "archive" | "trash" | "untrash" | "spam" | "unspam";
export const MOVE_FOLDER: Record<MailMoveOperation, "archive" | "trash" | "inbox" | "spam"> = {
  archive: "archive",
  trash: "trash",
  untrash: "inbox",
  spam: "spam",
  unspam: "inbox",
};
export const FLAG_EFFECT: Record<MailFlagOperation, ["is_read" | "is_starred", boolean]> = {
  mark_read: ["is_read", true],
  mark_unread: ["is_read", false],
  star: ["is_starred", true],
  unstar: ["is_starred", false],
};
const BACKOFF_MINUTES = [1, 5, 15, 60, 240];

export type ReplyToSend = {
  draftId: string;
  from: MailAddress;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  /** Texte d'Alex suivi de la citation du message d'origine. */
  body: string;
  /** Rendu HTML de la même révision (V7 M11 : document structuré, boutons) ; null pour un texte simple. */
  html: string | null;
  messageIdHeader: string;
  /** Le mail d'origine d'une réponse ; null pour un nouveau mail (V7 M11). */
  original: { providerId: string; threadId: string | null; messageIdHeader: string | null; references: string | null } | null;
  providerDraftId: string | null;
  /** Pièces jointes et images du texte, contenu prêt (V7 07B). Une image a son Content-ID quand le HTML la cite. */
  attachments: MimeAttachment[];
};

/** Ce qu'un compte de mail sait faire vers son fournisseur (Gmail, Outlook). */
export type MailRemote = {
  /** Le mail a-t-il déjà été envoyé (essai précédent dont la réponse s'est perdue) ? */
  alreadySent(reply: ReplyToSend): Promise<boolean>;
  /** Envoie ; `onDraftCreated` mémorise un brouillon intermédiaire (Outlook) avant l'envoi. */
  send(reply: ReplyToSend, onDraftCreated: (draftId: string) => Promise<void>): Promise<{ providerMessageId: string | null }>;
  archive(providerId: string): Promise<void>;
  markRead(providerId: string): Promise<void>;
  markUnread(providerId: string): Promise<void>;
  /** Corbeille du fournisseur, et retour (V7 M7). Jamais de suppression définitive. */
  trash(providerId: string): Promise<void>;
  untrash(providerId: string): Promise<void>;
  /** Indésirables du fournisseur, et retour dans la boîte de réception (étape 11A). */
  setSpam(providerId: string, spam: boolean): Promise<void>;
  /** Étoile Gmail ou drapeau Outlook : l'« Important » de SYLAS (V7 M5). */
  setStarred(providerId: string, starred: boolean): Promise<void>;
  /** Le contenu d'une pièce d'un mail reçu, pour un transfert (V7 07B) ; null si le fournisseur ne l'a plus. */
  originalAttachment?(providerId: string, attachmentId: string): Promise<Buffer | null>;
};

type OutboxRow = {
  id: string;
  operation: "send" | MailMoveOperation | MailFlagOperation;
  attempts: number;
  draft_id: string | null;
  mail_item_id: string | null;
  provider_id: string | null;
};

export async function pushMailOutbox(
  pool: Pool,
  connectorId: string,
  getRemote: () => Promise<MailRemote>,
  options: { actor: Actor; logger?: Logger; now?: Date; keyring?: Keyring },
): Promise<{ pushed: number; failed: number }> {
  const due = (
    await pool.query<OutboxRow>(
      `SELECT o.id::text, o.operation, o.attempts, o.draft_id, o.mail_item_id, m.provider_id
         FROM mail_outbox o LEFT JOIN mail_messages m ON m.item_id = o.mail_item_id
        WHERE o.connector_id = $1 AND o.status = 'pending' AND o.next_attempt_at <= coalesce($2::timestamptz, now())
        ORDER BY o.id LIMIT 20`,
      [connectorId, options.now ?? null],
    )
  ).rows;
  let pushed = 0;
  let failed = 0;
  if (!due.length) return { pushed, failed };
  const remote = await getRemote();
  for (const entry of due) {
    try {
      if (entry.operation === "send") await sendOne(pool, remote, connectorId, entry, options.actor, options.keyring);
      else if (entry.provider_id) {
        if (entry.operation === "archive") await remote.archive(entry.provider_id);
        else if (entry.operation === "trash") await remote.trash(entry.provider_id);
        else if (entry.operation === "untrash") await remote.untrash(entry.provider_id);
        else if (entry.operation === "spam" || entry.operation === "unspam")
          await remote.setSpam(entry.provider_id, entry.operation === "spam");
        else if (entry.operation === "mark_read") await remote.markRead(entry.provider_id);
        else if (entry.operation === "mark_unread") await remote.markUnread(entry.provider_id);
        else await remote.setStarred(entry.provider_id, entry.operation === "star");
        await withTransaction(pool, async (client) => {
          await client.query(`UPDATE mail_outbox SET status = 'done', done_at = now(), last_error = NULL WHERE id = $1`, [entry.id]);
          if (entry.operation === "archive") {
            await client.query(`UPDATE mail_messages SET folder = 'archive' WHERE item_id = $1 AND folder = 'inbox'`, [entry.mail_item_id]);
          } else if (entry.operation in MOVE_FOLDER) {
            await client.query(`UPDATE mail_messages SET folder = $2 WHERE item_id = $1`, [
              entry.mail_item_id,
              MOVE_FOLDER[entry.operation as MailMoveOperation],
            ]);
          } else {
            // Le fournisseur a confirmé : l'état local suit (une relève entre-temps ne l'a pas fait régresser).
            const [column, value] = FLAG_EFFECT[entry.operation as MailFlagOperation];
            await client.query(`UPDATE mail_messages SET ${column} = $2 WHERE item_id = $1`, [entry.mail_item_id, value]);
          }
        });
      } else {
        await pool.query(`UPDATE mail_outbox SET status = 'cancelled', done_at = now() WHERE id = $1`, [entry.id]);
      }
      pushed++;
    } catch (error) {
      // Accès refusé : le runner fait passer le compte « à réautoriser » ; l'envoi attendra.
      if (error instanceof Error && error.name === "ConnectorAuthError") throw error;
      failed++;
      await recordFailure(pool, connectorId, entry, error instanceof Error ? error.message : String(error), options);
    }
  }
  return { pushed, failed };
}

async function sendOne(
  pool: Pool,
  remote: MailRemote,
  connectorId: string,
  entry: OutboxRow,
  actor: Actor,
  keyring?: Keyring,
): Promise<void> {
  const reply = await loadReply(pool, entry.draft_id!);
  reply.attachments = await resolveAttachments(pool, remote, reply, keyring);
  const sent =
    entry.attempts > 0 && (await remote.alreadySent(reply))
      ? { providerMessageId: null }
      : await remote.send(reply, async (draftId) => {
          await pool.query(`UPDATE mail_drafts SET provider_draft_id = $2 WHERE id = $1`, [reply.draftId, draftId]);
          reply.providerDraftId = draftId;
        });
  await withTransaction(pool, async (client) => {
    await client.query(`UPDATE mail_outbox SET status = 'done', done_at = now(), last_error = NULL WHERE id = $1`, [entry.id]);
    const draft = (
      await client.query<{ follow_up: boolean }>(
        `UPDATE mail_drafts SET status = 'sent', sent_at = now(), provider_message_id = $2, last_error = NULL WHERE id = $1 RETURNING follow_up`,
        [reply.draftId, sent.providerMessageId],
      )
    ).rows[0];
    // Le mail est chez le fournisseur : SYLAS n'en garde pas une seconde copie des fichiers.
    await client.query(`DELETE FROM mail_draft_attachments WHERE draft_id = $1`, [reply.draftId]);
    await client.query(`DELETE FROM mail_draft_versions WHERE draft_id = $1`, [reply.draftId]);
    // Répondu = traité dans SYLAS.
    await client.query(`UPDATE mail_messages SET handled_at = coalesce(handled_at, now()) WHERE item_id = $1`, [entry.mail_item_id]);
    await emitEvent(client, {
      type: "mail.sent",
      actor,
      itemId: entry.mail_item_id,
      payload: { connectorId, followUp: draft?.follow_up ?? false },
    });
  });
}

/** La réponse telle que la base la décrit, avec les images que son document cite. */
type LoadedReply = ReplyToSend & { imageIds: string[]; logoId: string | null };

async function loadReply(db: Queryable, draftId: string): Promise<LoadedReply> {
  const row = (
    await db.query<{
      to_addresses: MailAddress[];
      cc_addresses: MailAddress[];
      bcc_addresses: MailAddress[];
      subject: string;
      body: string;
      document: unknown;
      message_id_header: string;
      provider_draft_id: string | null;
      account_address: string;
      provider_id: string | null;
      thread_id: string | null;
      original_message_id: string | null;
      references_header: string | null;
      from_address: string | null;
      from_name: string | null;
      sent_at: Date | null;
      received_at: Date | null;
      body_text: string | null;
      connector_kind: string;
      connector_config: { sendFormat?: unknown } | null;
      signature_choice: string;
      signature_body: string | null;
      signature_runs: Run[] | null;
      signature_logo: SignatureLogo | null;
      f_from_address: string | null;
      f_from_name: string | null;
      f_to: MailAddress[] | null;
      f_cc: MailAddress[] | null;
      f_subject: string | null;
      f_sent_at: Date | null;
      f_body_text: string | null;
    }>(
      `SELECT d.to_addresses, d.cc_addresses, d.bcc_addresses, d.subject, d.body, d.document, d.message_id_header, d.provider_draft_id,
              c.config->>'address' AS account_address,
              m.provider_id, m.thread_id, m.message_id_header AS original_message_id, m.references_header,
              m.from_address, m.from_name, m.sent_at, m.received_at, m.body_text, c.kind AS connector_kind, c.config AS connector_config,
              d.signature_choice, d.signature_body, d.signature_runs, d.signature_logo,
              f.from_address AS f_from_address, f.from_name AS f_from_name, f.to_addresses AS f_to, f.cc_addresses AS f_cc,
              f.subject AS f_subject, coalesce(f.sent_at, f.received_at) AS f_sent_at, coalesce(f.body_text, f.snippet) AS f_body_text
         FROM mail_drafts d
         LEFT JOIN mail_messages m ON m.item_id = d.mail_item_id
         LEFT JOIN mail_messages f ON f.item_id = d.forward_of
         JOIN connectors c ON c.id = coalesce(m.connector_id, d.connector_id)
        WHERE d.id = $1`,
      [draftId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "brouillon introuvable");
  // La citation protégée, écrite au même endroit que l'aperçu : la réponse cite son mail, le transfert le reprend.
  const quote = row.provider_id
    ? quoteOriginal({
        from: row.from_address ? { name: row.from_name, address: row.from_address } : null,
        sentAt: row.sent_at ?? row.received_at,
        bodyText: row.body_text,
      })
    : row.f_subject !== null
      ? forwardQuote({
          from: row.f_from_address ? { name: row.f_from_name, address: row.f_from_address } : null,
          to: row.f_to ?? [],
          cc: row.f_cc ?? [],
          sentAt: row.f_sent_at,
          subject: row.f_subject,
          bodyText: row.f_body_text,
        })
      : null;
  // Un compte « texte seul » ne reçoit que la version texte (Alex l'a accepté avant l'envoi).
  const textOnly = sendFormatOf(row.connector_kind, row.connector_config) === "text";
  // Une seule signature, avant la citation ; « Aucune » n'en met pas.
  const signature =
    row.signature_choice !== "none" && row.signature_body?.trim()
      ? { body: row.signature_body, runs: row.signature_runs, logo: row.signature_logo }
      : null;
  // Un document structuré donne les deux rendus de la même révision ; un texte d'avant reste un texte.
  const document = row.document ? composeDocSchema.parse(row.document) : null;
  return {
    draftId,
    from: { name: null, address: row.account_address },
    to: row.to_addresses,
    cc: row.cc_addresses,
    bcc: row.bcc_addresses,
    subject: row.subject,
    body: document ? renderText(document, { quote, signature }) : quote ? `${row.body}\n\n${quote}` : row.body,
    html: document && !textOnly ? renderHtml(document, { quote, signature }) : null,
    messageIdHeader: row.message_id_header,
    original: row.provider_id
      ? {
          providerId: row.provider_id,
          threadId: row.thread_id,
          messageIdHeader: row.original_message_id,
          references: row.references_header,
        }
      : null,
    providerDraftId: row.provider_draft_id,
    attachments: [],
    imageIds: document ? document.blocks.flatMap((b) => (b.type === "image" ? [b.attachmentId] : [])) : [],
    // Sans version HTML, rien ne cite le logo : il ne part pas en pièce jointe perdue.
    logoId: document && !textOnly ? (signature?.logo?.id ?? null) : null,
  };
}

/**
 * Le contenu de chaque pièce, au moment d'envoyer : déchiffré pour un fichier déposé, relu chez le fournisseur pour
 * une pièce du mail transféré. Une image du texte qui n'est plus citée ne part pas ; une pièce introuvable arrête
 * l'envoi (avec sa raison) au lieu de partir sans elle.
 */
async function resolveAttachments(pool: Pool, remote: MailRemote, reply: LoadedReply, keyring?: Keyring): Promise<MimeAttachment[]> {
  const { imageIds } = reply;
  const hasHtml = reply.html !== null;
  const count = (
    await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM mail_draft_attachments WHERE draft_id = $1`, [reply.draftId])
  ).rows[0]!.n;
  if (!count && !reply.logoId) return [];
  if (!keyring) throw new Error("trousseau absent : les pièces jointes ne peuvent pas être lues");
  const list: OutgoingAttachment[] = await outgoingAttachments(pool, keyring, reply.draftId);
  const out: MimeAttachment[] = [];
  for (const a of list) {
    if (a.inline && !imageIds.includes(a.id)) continue;
    let content = a.content;
    if (!content && a.source) {
      content = remote.originalAttachment ? await remote.originalAttachment(a.source.providerId, a.source.attachmentId) : null;
      if (!content) throw new Error(`La pièce « ${a.filename} » du mail transféré n'est plus disponible chez le fournisseur.`);
    }
    out.push({ filename: a.filename, mimeType: a.mimeType, content: content!, contentId: a.inline && hasHtml ? inlineCid(a.id) : null });
  }
  if (reply.logoId) {
    const logo = await readLogo(pool, keyring, reply.logoId);
    if (!logo) throw new Error("Le logo de la signature n'est plus dans SYLAS : choisis à nouveau la signature, puis renvoie.");
    const extension = logo.mimeType === "image/png" ? "png" : "jpg";
    out.push({ filename: `logo.${extension}`, mimeType: logo.mimeType, content: logo.bytes, contentId: logoCid(reply.logoId) });
  }
  return out;
}

async function recordFailure(
  pool: Pool,
  connectorId: string,
  entry: OutboxRow,
  message: string,
  options: { actor: Actor; logger?: Logger; now?: Date },
): Promise<void> {
  const attempts = entry.attempts + 1;
  const final = attempts >= MAX_SEND_ATTEMPTS;
  const error = message.replace(/\s+/g, " ").slice(0, 300);
  options.logger?.warn("boîte d'envoi des mails : échec", { connectorId, operation: entry.operation, attempts });
  await withTransaction(pool, async (client) => {
    await client.query(
      `UPDATE mail_outbox SET attempts = $2, last_error = $3, status = CASE WHEN $4 THEN 'failed' ELSE 'pending' END,
         next_attempt_at = coalesce($5::timestamptz, now()) + make_interval(mins => $6)
       WHERE id = $1`,
      [entry.id, attempts, error, final, options.now ?? null, BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length) - 1]],
    );
    if (entry.operation !== "send") return;
    await client.query(`UPDATE mail_drafts SET last_error = $2, status = CASE WHEN $3 THEN 'failed' ELSE status END WHERE id = $1`, [
      entry.draft_id,
      error,
      final,
    ]);
    if (final) {
      await emitEvent(client, {
        type: "mail.send_failed",
        actor: options.actor,
        itemId: entry.mail_item_id,
        payload: { connectorId, attempts },
      });
      await notify(client, {
        level: "warning",
        title: entry.mail_item_id ? "Réponse non envoyée" : "Mail non envoyé",
        body: entry.mail_item_id
          ? "Après plusieurs essais, la réponse n'est pas partie. Ouvre le mail pour réessayer."
          : "Après plusieurs essais, le mail n'est pas parti. Rouvre le brouillon pour réessayer.",
        href: entry.mail_item_id ? `/mails/${entry.mail_item_id}` : `/mails?vue=brouillons&redaction=${entry.draft_id}`,
        itemId: entry.mail_item_id,
        source: options.actor,
        dedupeKey: `mail-send-failed-${entry.draft_id}`,
      });
    }
  });
}

/** « Réessayer » une réponse en échec : elle repart tout de suite. */
export async function retryReply(db: Queryable, mailItemId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const draft = (
      await client.query<{ id: string; connector_id: string }>(
        `SELECT d.id, m.connector_id FROM mail_drafts d JOIN mail_messages m ON m.item_id = d.mail_item_id
          WHERE d.mail_item_id = $1 AND d.status = 'failed' FOR UPDATE OF d`,
        [mailItemId],
      )
    ).rows[0];
    if (!draft) throw new AppError("NOT_FOUND", "aucune réponse en échec");
    await client.query(`UPDATE mail_drafts SET status = 'queued', last_error = NULL WHERE id = $1`, [draft.id]);
    // L'ancienne entrée garde son nombre d'essais : la vérification « déjà envoyé ? » reste faite.
    await client.query(
      `UPDATE mail_outbox SET status = 'pending', next_attempt_at = now(), attempts = greatest(attempts, 1) WHERE draft_id = $1 AND status = 'failed'`,
      [draft.id],
    );
    await audit(client, {
      actor,
      action: "mail.reply_queued",
      target: mailItemId,
      details: { connectorId: draft.connector_id, retry: true },
    });
  });
}

/** Demande de rangement dans les archives du fournisseur (bouton, ou règle « newsletters » activée par Alex). */
export async function queueArchive(
  db: Queryable,
  mailItemId: string,
  options: { automatic: boolean; actor: Actor; meta?: { ipAddress?: string | null; userAgent?: string | null } },
): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const mail = (
      await client.query<{ connector_id: string; folder: string }>(`SELECT connector_id, folder FROM mail_messages WHERE item_id = $1`, [
        mailItemId,
      ])
    ).rows[0];
    if (!mail) throw new AppError("NOT_FOUND");
    if (mail.folder !== "inbox") return false;
    const inserted = await client.query(
      `INSERT INTO mail_outbox (connector_id, operation, mail_item_id) VALUES ($1, 'archive', $2)
       ON CONFLICT (mail_item_id, operation) WHERE status = 'pending' AND operation <> 'send' DO NOTHING`,
      [mail.connector_id, mailItemId],
    );
    if (!inserted.rowCount) return false;
    await emitEvent(client, {
      type: "mail.archive_requested",
      actor: options.actor,
      itemId: mailItemId,
      payload: { connectorId: mail.connector_id, automatic: options.automatic },
    });
    if (!options.automatic) {
      await audit(client, { actor: options.actor, action: "mail.archive_requested", target: mailItemId, ...options.meta });
    }
    return true;
  });
}
