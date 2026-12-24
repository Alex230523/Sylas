import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { isProjectContext, NOT_PROJECT_IDS } from "../../lib/contexts/projects";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { stripQuotedReply } from "../mail/html";
import { sensitiveReason } from "./protect";
import { MIN_SAMPLES, readStyle, RELATIONS, styleTraitsSchema, type StyleRelation, type StyleTraits } from "./style-traits";

/**
 * Les profils de « Mon style personnel » (Communication V7, M10, étape 13A) : un par projet et type de relation, relevé
 * sur place dans les mails envoyés quand Alex le demande, puis modifiable, suspendu, repris, relevé de nouveau ou effacé.
 * Un projet ne lit que ses propres mails.
 */
export type WritingStyle = {
  id: string;
  contextId: string | null;
  relation: StyleRelation;
  traits: StyleTraits;
  /** Les traits corrigés par Alex. */
  corrected: (keyof StyleTraits)[];
  samples: number;
  suspended: boolean;
  learnedAt: Date;
};

const MONTHS = 12;
const LIMIT = 300;
type Row = {
  id: string;
  context_id: string | null;
  relation: StyleRelation;
  learned: StyleTraits;
  chosen: Partial<StyleTraits>;
  samples: number;
  suspended_at: Date | null;
  learned_at: Date;
};
const toStyle = (r: Row): WritingStyle => ({
  id: r.id,
  contextId: r.context_id,
  relation: r.relation,
  traits: styleTraitsSchema.parse({ ...r.learned, ...r.chosen }),
  corrected: Object.keys(r.chosen) as (keyof StyleTraits)[],
  samples: r.samples,
  suspended: r.suspended_at !== null,
  learnedAt: r.learned_at,
});

export async function listStyles(db: Queryable): Promise<WritingStyle[]> {
  return (await db.query<Row>("SELECT * FROM writing_styles ORDER BY context_id NULLS FIRST, relation")).rows.map(toStyle);
}

/**
 * La relation d'un destinataire : son rôle en cours dans le carnet (celui du projet d'abord). Deux rôles de natures
 * différentes, ou une personne inconnue : « autres ».
 */
const RELATION_OF = (addressSql: string, contextSql: string) => `coalesce((
  SELECT CASE WHEN count(DISTINCT x.group_id) = 1 THEN min(x.group_id) END FROM (
    SELECT CASE WHEN t.family IN ('famille', 'personnelle') THEN 'proches' ELSE 'pro' END AS group_id,
           r.context_id IS NOT NULL AS in_project, bool_or(r.context_id IS NOT NULL) OVER () AS any_project
      FROM crm_emails e JOIN crm_people p ON p.item_id = e.person_item_id AND p.merged_into IS NULL
      JOIN crm_person_roles r ON r.person_item_id = p.item_id AND r.ended_on IS NULL AND r.validation = 'validated'
                             AND (r.context_id IS NULL OR r.context_id = ${contextSql})
      JOIN crm_relation_types t ON t.id = r.type_id
     WHERE e.email = lower(${addressSql})) x
   WHERE x.in_project = x.any_project), 'autres')`;

/** Le projet d'un mail ; une casquette qui n'en est pas un (Perso, Famille…) compte comme « hors projet ». */
const NOT_PROJECTS = `ARRAY[${[...NOT_PROJECT_IDS].map((id) => `'${id}'`).join(", ")}]`;
const PROJECT = `(SELECT c.id FROM contexts c WHERE c.id = i.context_id AND c.archived_at IS NULL
   AND c.id <> ALL(${NOT_PROJECTS}) AND coalesce(c.parent_id, '') <> ALL(${NOT_PROJECTS}))`;

const SENT = `m.folder = 'sent' AND i.archived_at IS NULL AND NOT m.is_bulk AND m.body_text <> ''
  AND coalesce(m.sent_at, m.received_at) > now() - interval '${MONTHS} months'
  AND m.subject !~* '^\\s*(fwd?|tr|wg|doorst)\\s*:'`;

/** Où un profil est possible : combien de mails envoyés, par projet et relation. Des nombres, aucun texte lu. */
export async function styleScopes(db: Queryable): Promise<{ contextId: string | null; relation: StyleRelation; mails: number }[]> {
  return (
    await db.query<{ context_id: string | null; relation: StyleRelation; mails: number }>(
      `SELECT s.context_id, s.relation, count(*)::int AS mails FROM (
         SELECT ${PROJECT} AS context_id,
                ${RELATION_OF("m.to_addresses->0->>'address'", PROJECT)} AS relation
           FROM mail_messages m JOIN items i ON i.id = m.item_id
          WHERE ${SENT}) s
        GROUP BY 1, 2 HAVING count(*) >= ${MIN_SAMPLES} ORDER BY 3 DESC`,
    )
  ).rows.map((r) => ({ contextId: r.context_id, relation: r.relation, mails: r.mails }));
}

/** Ce qu'Alex a vraiment écrit : sans citation, signature, transfert ni passage sensible. */
export function ownText(body: string, signatures: readonly string[]): string | null {
  let text = stripQuotedReply(body.replace(/\r\n/g, "\n"));
  text = text.split(/\n-- ?\n/)[0]!;
  if (/^-{2,}\s*(?:message transféré|forwarded message|doorgestuurd bericht)/im.test(text)) return null;
  for (const s of signatures) {
    const at = s.trim() ? text.lastIndexOf(s.trim()) : -1;
    if (at >= 0) text = text.slice(0, at);
  }
  text = text.trim();
  return text.length >= 20 && !sensitiveReason(text) ? text : null;
}

export const styleScopeInput = z.strictObject({
  contextId: z.string().max(64).nullable(),
  relation: z.enum(RELATIONS),
  consent: z.literal(true, { error: "Accord requis avant de relire tes mails envoyés" }),
});

/** Relever (ou relever de nouveau) un profil. `chosen` repart de zéro : c'est « Réinitialiser ». */
export async function learnStyle(
  db: Queryable,
  input: z.input<typeof styleScopeInput>,
  actor: Actor,
): Promise<{ id: string; samples: number }> {
  const data = styleScopeInput.parse(input);
  return withTransaction(db, async (client) => {
    if (data.contextId) {
      const row = (
        await client.query<{ id: string; parent_id: string | null }>(
          "SELECT id, parent_id FROM contexts WHERE id = $1 AND archived_at IS NULL",
          [data.contextId],
        )
      ).rows[0];
      if (!row || !isProjectContext(row)) throw new AppError("INVALID_INPUT", "Un style suit un projet existant.");
    }
    const signatures = (await client.query<{ body: string }>("SELECT body FROM mail_signatures ORDER BY length(body) DESC")).rows.map(
      (r) => r.body,
    );
    const rows = (
      await client.query<{ body: string }>(
        `SELECT left(m.body_text, 20000) AS body FROM mail_messages m JOIN items i ON i.id = m.item_id
          WHERE ${SENT} AND ${PROJECT} IS NOT DISTINCT FROM $1
            AND ${RELATION_OF("m.to_addresses->0->>'address'", "$1::text")} = $2
          ORDER BY coalesce(m.sent_at, m.received_at) DESC LIMIT ${LIMIT}`,
        [data.contextId, data.relation],
      )
    ).rows;
    const texts = rows.flatMap((r) => ownText(r.body, signatures) ?? []);
    const traits = readStyle(texts);
    if (!traits)
      throw new AppError(
        "INVALID_INPUT",
        `Trop peu de mails utilisables ici (${texts.length}, il en faut ${MIN_SAMPLES}) : SYLAS reste neutre.`,
      );
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO writing_styles (context_id, relation, learned, samples) VALUES ($1, $2, $3, $4)
         ON CONFLICT (coalesce(context_id, ''), relation)
         DO UPDATE SET learned = EXCLUDED.learned, chosen = '{}', samples = EXCLUDED.samples, learned_at = now(), suspended_at = NULL RETURNING id`,
        [data.contextId, data.relation, JSON.stringify(traits), texts.length],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "writing.style_changed", actor, payload: { change: "learned" } });
    return { id, samples: texts.length };
  });
}

export const styleUpdateInput = z
  .strictObject({ id: z.uuid(), traits: styleTraitsSchema.partial().optional(), suspended: z.boolean().optional() })
  .refine((v) => v.traits !== undefined || v.suspended !== undefined, "rien à modifier");

export async function updateStyle(db: Queryable, input: z.input<typeof styleUpdateInput>, actor: Actor): Promise<{ saved: true }> {
  const data = styleUpdateInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = (await client.query<Row>("SELECT * FROM writing_styles WHERE id = $1 FOR UPDATE", [data.id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "Ce profil n'existe plus.");
    // Une correction identique à ce qui a été relevé n'en est pas une.
    const learned = row.learned as Record<string, unknown>;
    const chosen = Object.fromEntries(
      Object.entries({ ...row.chosen, ...data.traits }).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(learned[k])),
    );
    await client.query(
      `UPDATE writing_styles SET chosen = $2, suspended_at = CASE WHEN $3::boolean IS NULL THEN suspended_at WHEN $3 THEN coalesce(suspended_at, now()) END
        WHERE id = $1`,
      [data.id, JSON.stringify(chosen), data.suspended ?? null],
    );
    await emitEvent(client, {
      type: "writing.style_changed",
      actor,
      payload: { change: data.suspended === undefined ? "edited" : data.suspended ? "suspended" : "resumed" },
    });
    return { saved: true as const };
  });
}

export async function deleteStyle(db: Queryable, input: { id: string }, actor: Actor): Promise<{ deleted: true }> {
  return withTransaction(db, async (client) => {
    const gone = await client.query("DELETE FROM writing_styles WHERE id = $1", [z.uuid().parse(input.id)]);
    if (!gone.rowCount) throw new AppError("NOT_FOUND", "Ce profil n'existe plus.");
    await emitEvent(client, { type: "writing.style_changed", actor, payload: { change: "deleted" } });
    return { deleted: true as const };
  });
}

export const styleQuery = z.strictObject({
  contextId: z.string().max(64).nullable().default(null),
  addresses: z.array(z.string().max(320)).max(50).default([]),
});

/**
 * Les profils utilisables pour une rédaction, et celui qui convient : même projet, même relation pour tous les
 * destinataires. Rien d'évident (aucun destinataire, relations mêlées) : `suggested` est nul, Alex choisit. Le profil
 * d'un autre projet n'est jamais proposé.
 */
export async function stylesFor(
  db: Queryable,
  input: z.input<typeof styleQuery>,
): Promise<{ styles: WritingStyle[]; suggested: string | null }> {
  const data = styleQuery.parse(input);
  const styles = (await listStyles(db)).filter((s) => !s.suspended && s.contextId === data.contextId);
  if (!styles.length || !data.addresses.length) return { styles, suggested: null };
  const relations = (
    await db.query<{ relation: StyleRelation }>(
      `SELECT DISTINCT ${RELATION_OF("a.address", "$2::text")} AS relation FROM unnest($1::text[]) AS a(address)`,
      [data.addresses, data.contextId],
    )
  ).rows;
  return { styles, suggested: relations.length === 1 ? (styles.find((s) => s.relation === relations[0]!.relation)?.id ?? null) : null };
}

/** Le profil d'une réécriture ; suspendu ou effacé entre-temps, il ne sert plus. */
export async function activeStyle(db: Queryable, id: string): Promise<StyleTraits> {
  const row = (await db.query<Row>("SELECT * FROM writing_styles WHERE id = $1 AND suspended_at IS NULL", [id])).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "Ce profil de style est suspendu ou effacé.");
  return toStyle(row).traits;
}
