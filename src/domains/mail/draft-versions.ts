import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import type { Actor } from "../../lib/audit/audit";
import { checkDoc, composeDocSchema, renderText, type ComposeDoc, type Run } from "./compose-doc";
import { compareVersions, signatureKey, summarizeDiff, type VersionContent } from "./compose-diff";

/**
 * L'historique d'un brouillon (Communication V7, 11.4). Une version garde le texte — document, objet, signature —,
 * jamais les destinataires, le compte ni les pièces jointes : une restauration ne peut donc pas les rétablir. Les
 * étapes manuelles de 5 minutes forment une seule version, mise à jour : pas une version par touche (une longue séance en
 * donne une toutes les 5 minutes).
 * L'IA, une restauration ou la variante d'une autre fenêtre ont chacune la leur, et le texte d'origine est gardé avant
 * la première opération de l'IA. Ces versions sont distinctes de l'annulation immédiate de la fenêtre (Cmd+Z).
 * Elles ne vivent que le temps du brouillon : effacées à l'envoi et à la suppression. Rien n'en passe aux journaux.
 */
export type VersionOrigin = "manual" | "ai" | "restore" | "conflict" | "original";
export type DraftVersionSummary = { id: string; origin: VersionOrigin; nature: string; createdAt: Date; updatedAt: Date };
export type DraftVersion = DraftVersionSummary & VersionContent;

export const VERSION_GROUP_MINUTES = 5;
export const MAX_VERSIONS = 60;

export const ORIGIN_LABEL: Record<VersionOrigin, string> = {
  manual: "Manuel",
  ai: "IA",
  restore: "Restauration",
  conflict: "Autre fenêtre",
  original: "Texte d'origine",
};

type Row = {
  id: string;
  origin: VersionOrigin;
  nature: string;
  subject: string;
  document: ComposeDoc;
  signature_body: string | null;
  signature_runs: Run[] | null;
  created_at: Date;
  updated_at: Date;
  fresh: boolean;
};

const toVersion = (r: Row): DraftVersion => ({
  id: r.id,
  origin: r.origin,
  nature: r.nature,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  subject: r.subject,
  document: composeDocSchema.parse(r.document),
  signatureBody: r.signature_body,
  signatureRuns: r.signature_runs,
});

const COLUMNS = `id, origin, nature, subject, document, signature_body, signature_runs, created_at, updated_at,
  created_at > now() - make_interval(mins => ${VERSION_GROUP_MINUTES}) AS fresh`;

async function latest(db: Queryable, draftId: string, limit: number): Promise<Row[]> {
  return (
    await db.query<Row>(`SELECT ${COLUMNS} FROM mail_draft_versions WHERE draft_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`, [
      draftId,
      limit,
    ])
  ).rows;
}

const same = (a: VersionContent, b: VersionContent) =>
  a.subject === b.subject && signatureKey(a) === signatureKey(b) && JSON.stringify(a.document) === JSON.stringify(b.document);

/** Garde une version ; une étape manuelle récente met à jour la version manuelle en cours au lieu d'en créer une. */
export async function recordVersion(
  db: Queryable,
  draftId: string,
  origin: VersionOrigin,
  content: VersionContent,
  nature?: string,
): Promise<void> {
  const [last, before] = await latest(db, draftId, 2);
  const lastContent = last ? toVersion(last) : null;
  if ((origin === "manual" || origin === "conflict") && lastContent && same(lastContent, content)) return;
  if (origin === "manual" && last?.origin === "manual" && last.fresh) {
    const base = before ? toVersion(before) : null;
    await db.query(
      `UPDATE mail_draft_versions SET subject = $2, document = $3, signature_body = $4, nature = $5, signature_runs = $6, updated_at = now() WHERE id = $1`,
      [
        last.id,
        content.subject,
        JSON.stringify(content.document),
        content.signatureBody,
        base ? summarizeDiff(compareVersions(base, content)) : "Premier état",
        content.signatureRuns ? JSON.stringify(content.signatureRuns) : null,
      ],
    );
    return;
  }
  const label = nature ?? (lastContent ? summarizeDiff(compareVersions(lastContent, content)) : "Premier état");
  await db.query(
    `INSERT INTO mail_draft_versions (draft_id, origin, nature, subject, document, signature_body, signature_runs) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      draftId,
      origin,
      label.slice(0, 300),
      content.subject,
      JSON.stringify(content.document),
      content.signatureBody,
      content.signatureRuns ? JSON.stringify(content.signatureRuns) : null,
    ],
  );
  // Au-delà de la limite, les plus anciennes partent — jamais le texte d'origine d'avant l'IA.
  await db.query(
    `DELETE FROM mail_draft_versions WHERE id IN (
       SELECT id FROM mail_draft_versions WHERE draft_id = $1 AND origin <> 'original'
        ORDER BY created_at DESC, id DESC OFFSET $2)`,
    [draftId, MAX_VERSIONS],
  );
}

export async function listVersions(db: Queryable, draftId: string): Promise<DraftVersionSummary[]> {
  if (!z.uuid().safeParse(draftId).success) return [];
  return (await latest(db, draftId, MAX_VERSIONS + 1)).map((r) => ({
    id: r.id,
    origin: r.origin,
    nature: r.nature,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function getVersion(db: Queryable, draftId: string, versionId: string): Promise<DraftVersion | null> {
  if (!z.uuid().safeParse(draftId).success || !z.uuid().safeParse(versionId).success) return null;
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM mail_draft_versions WHERE id = $1 AND draft_id = $2`, [versionId, draftId]))
    .rows[0];
  return row ? toVersion(row) : null;
}

export async function deleteVersions(db: Queryable, draftId: string): Promise<void> {
  await db.query(`DELETE FROM mail_draft_versions WHERE draft_id = $1`, [draftId]);
}

const TIME = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "Europe/Brussels" });

export const restoreInput = z.strictObject({ draftId: z.uuid(), versionId: z.uuid(), revision: z.number().int().min(1) });

/**
 * Restaurer une version : le texte et l'objet seulement (destinataires, compte, pièces jointes et signature restent
 * ceux d'aujourd'hui), en une nouvelle révision et une nouvelle version — les plus récentes restent. Les liens, images
 * et boutons sont revérifiés ; ce qui n'est plus valable est dit. Rien n'est envoyé.
 */
export async function restoreVersion(
  db: Queryable,
  input: z.input<typeof restoreInput>,
  actor: Actor,
): Promise<{ revision: number; subject: string; document: ComposeDoc; warnings: string[] }> {
  const data = restoreInput.parse(input);
  return withTransaction(db, async (client) => {
    const draft = (
      await client.query<{ status: string; revision: number; signature_body: string | null; signature_runs: Run[] | null }>(
        `SELECT status, revision, signature_body, signature_runs FROM mail_drafts WHERE id = $1 FOR UPDATE`,
        [data.draftId],
      )
    ).rows[0];
    if (!draft || draft.status === "discarded" || draft.status === "sent") throw new AppError("NOT_FOUND", "Ce brouillon n'existe plus.");
    if (draft.status === "queued") throw new AppError("CONFLICT", "Ce mail est déjà en cours d'envoi : rien n'est restauré.");
    if (draft.revision !== data.revision)
      throw new AppError("CONFLICT", "Ce brouillon a changé dans une autre fenêtre : recharge-le avant de restaurer.");
    const version = await getVersion(client, data.draftId, data.versionId);
    if (!version) throw new AppError("NOT_FOUND", "Cette version n'existe plus.");
    const inline = new Set(
      (await client.query<{ id: string }>(`SELECT id FROM mail_draft_attachments WHERE draft_id = $1 AND inline`, [data.draftId])).rows.map(
        (r) => r.id,
      ),
    );
    const warnings = [
      ...checkDoc(version.document).map((i) => i.message),
      ...(version.document.blocks.some((b) => b.type === "image" && !inline.has(b.attachmentId))
        ? ["Une image de cette version n'est plus jointe : retire-la ou insère-la à nouveau avant d'envoyer."]
        : []),
    ];
    const revision = (
      await client.query<{ revision: number }>(
        `UPDATE mail_drafts SET document = $2, body = $3, subject = $4, revision = revision + 1, edited_by_owner = true, status = 'draft',
                last_error = NULL
          WHERE id = $1 RETURNING revision`,
        [data.draftId, JSON.stringify(version.document), renderText(version.document), version.subject],
      )
    ).rows[0]!.revision;
    await recordVersion(
      client,
      data.draftId,
      "restore",
      { subject: version.subject, document: version.document, signatureBody: draft.signature_body, signatureRuns: draft.signature_runs },
      `Restauration de la version du ${DAY.format(version.updatedAt)} à ${TIME.format(version.updatedAt)} (${ORIGIN_LABEL[version.origin].toLowerCase()})`,
    );
    await emitEvent(client, { type: "mail.composition_restored", actor, payload: {} });
    return { revision, subject: version.subject, document: version.document, warnings };
  });
}
