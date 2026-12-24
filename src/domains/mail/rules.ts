import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { isProjectContext } from "../../lib/contexts/projects";
import { listContexts } from "../../lib/contexts/contexts";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { domainOf, FREE_CONTEXT, senderContextFor, senderSchema, sentBy, setSenderContext } from "./senders";
import { isSharedDomain } from "./shared-domains";

/**
 * Règles de classement (V7 M5, étape 11A) : « Ce fil », « Cette adresse », « Tout le domaine », vers un projet existant
 * ou une des 22 catégories. Rien ne bouge chez le fournisseur : ce sont des vues.
 *
 * Ordre de décision : choix à la main sur un mail, règle du fil, règle d'adresse, règle de domaine, puis le tri. Une
 * règle rétroactive dit d'abord combien de mails elle change, ne touche jamais un choix fait à la main, et s'annule.
 */
export const RULE_SCOPES = ["thread", "address", "domain"] as const;
export type RuleScope = (typeof RULE_SCOPES)[number];
const target = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const rulePreviewInput = z.strictObject({
  mailId: z.uuid(),
  scope: z.enum(RULE_SCOPES),
  kind: z.enum(["project", "category"]),
  targetId: target,
});
export const ruleApplyInput = rulePreviewInput.extend({
  /** Appliquer aussi aux mails déjà là ; sinon, seulement aux prochains (une règle de fil vise toujours tout le fil). */
  retroactive: z.boolean().default(false),
  /** Alex a vu qu'un domaine partagé vise beaucoup de monde. */
  acceptShared: z.boolean().default(false),
});

type Anchor = { connectorId: string; threadKey: string; address: string | null; sender: string | null };

async function anchorOf(db: Queryable, mailId: string, scope: RuleScope): Promise<Anchor> {
  const row = (
    await db.query<{ connector_id: string; thread_key: string; address: string | null }>(
      `SELECT connector_id, coalesce(thread_id, provider_id) AS thread_key, lower(from_address) AS address FROM mail_messages WHERE item_id = $1`,
      [mailId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "Mail introuvable.");
  if (scope !== "thread" && !row.address) throw new AppError("INVALID_INPUT", "Ce mail n'a pas d'expéditeur.");
  const sender = scope === "thread" ? null : senderSchema.parse(scope === "domain" ? domainOf(row.address!) : row.address);
  return { connectorId: row.connector_id, threadKey: row.thread_key, address: row.address, sender };
}

async function checkTarget(db: Queryable, kind: "project" | "category", id: string): Promise<void> {
  const ok =
    kind === "project"
      ? (await listContexts(db)).some((c) => c.id === id && isProjectContext(c) && !c.archived_at)
      : Boolean((await db.query(`SELECT 1 FROM communication_categories WHERE id = $1`, [id])).rowCount);
  if (!ok) throw new AppError("INVALID_INPUT", kind === "project" ? "Ce projet n'existe pas ou est archivé." : "Catégorie inconnue.");
}

/** Les mails d'une portée : $1 = compte, $2 = fil, $3 = expéditeur (null pour un fil). */
const IN_SCOPE = `(($3::text IS NULL AND m.connector_id = $1 AND coalesce(m.thread_id, m.provider_id) = $2)
                   OR ($3::text IS NOT NULL AND ${sentBy("$3::text")}))`;
const scopeParams = (a: Anchor) => [a.connectorId, a.threadKey, a.sender];
/** Un choix d'Alex sur ce mail et cette catégorie (gardée ou écartée) prime sur toute règle. */
const MANUAL_CATEGORY = `EXISTS (SELECT 1 FROM mail_categories mc WHERE mc.mail_item_id = m.item_id AND mc.category_id = $4 AND mc.source = 'manual')`;
const VALIDATED = `EXISTS (SELECT 1 FROM mail_categories vc WHERE vc.mail_item_id = m.item_id AND vc.category_id = $4 AND vc.validation = 'validated')`;

export type RulePreview = {
  /** Mails déjà là que la règle changerait. */
  changes: number;
  /** Mails de la portée laissés tels quels : choix à la main, fil rangé à part, adresse reliée à part. */
  kept: number;
  shared: boolean;
  /** Le projet déjà donné à cette portée, s'il est différent : la règle le remplace. */
  replaces: string | null;
};

export async function previewRule(db: Queryable, input: z.input<typeof rulePreviewInput>): Promise<RulePreview> {
  const data = rulePreviewInput.parse(input);
  await checkTarget(db, data.kind, data.targetId);
  const anchor = await anchorOf(db, data.mailId, data.scope);
  const params = [...scopeParams(anchor), data.targetId];
  const free = data.kind === "category" ? `NOT ${MANUAL_CATEGORY}` : data.scope === "thread" ? "true" : FREE_CONTEXT("$3::text");
  const differs = data.kind === "category" ? `NOT ${VALIDATED}` : `i.context_id IS DISTINCT FROM $4`;
  const counts = (
    await db.query<{ changes: number; kept: number }>(
      `SELECT count(*) FILTER (WHERE ${free})::int AS changes, count(*) FILTER (WHERE NOT (${free}))::int AS kept
         FROM mail_messages m JOIN items i ON i.id = m.item_id WHERE ${IN_SCOPE} AND ${differs}`,
      params,
    )
  ).rows[0]!;
  const previous = data.kind === "project" ? await currentContext(db, data.scope, anchor) : null;
  const label =
    previous && previous !== data.targetId
      ? ((await db.query<{ label: string }>(`SELECT label FROM contexts WHERE id = $1`, [previous])).rows[0]?.label ?? null)
      : null;
  return { ...counts, shared: data.scope === "domain" && isSharedDomain(anchor.sender!), replaces: label };
}

/** Le projet que la règle de cette portée exacte donne aujourd'hui. */
async function currentContext(db: Queryable, scope: RuleScope, a: Anchor): Promise<string | null> {
  const row =
    scope === "thread"
      ? await db.query<{ c: string }>(
          `SELECT context_id AS c FROM mail_rules WHERE connector_id = $1 AND thread_key = $2 AND context_id IS NOT NULL`,
          [a.connectorId, a.threadKey],
        )
      : await db.query<{ c: string }>(`SELECT context_id AS c FROM mail_sender_contexts WHERE sender = $1`, [a.sender]);
  return row.rows[0]?.c ?? null;
}

export type RuleResult = { mails: number; undo: { kind: "project" | "category"; id: string } | null };

export async function applyRule(db: Queryable, input: z.input<typeof ruleApplyInput>, actor: Actor): Promise<RuleResult> {
  const data = ruleApplyInput.parse(input);
  return withTransaction(db, async (client) => {
    await checkTarget(client, data.kind, data.targetId);
    const anchor = await anchorOf(client, data.mailId, data.scope);
    if (data.scope === "domain" && isSharedDomain(anchor.sender!) && !data.acceptShared)
      throw new AppError("INVALID_INPUT", `${anchor.sender!.slice(1)} est partagé par beaucoup de monde : confirme, ou choisis l'adresse.`);
    const retroactive = data.retroactive || data.scope === "thread";
    const result =
      data.kind === "category"
        ? await applyCategory(client, data.scope, anchor, data.targetId, retroactive)
        : await applyProject(client, data.scope, anchor, data.targetId, retroactive, actor);
    await emitEvent(client, {
      type: "mail.rule_changed",
      actor,
      payload: { change: "applied", scope: data.scope, target: data.kind, mails: result.mails },
    });
    await audit(client, { actor, action: "mail.rule_applied", details: { scope: data.scope, target: data.kind, mails: result.mails } });
    return { mails: result.mails, undo: result.undoable ? { kind: data.kind, id: result.id } : null };
  });
}

async function applyCategory(client: Queryable, scope: RuleScope, a: Anchor, categoryId: string, retroactive: boolean) {
  const thread = scope === "thread";
  const key = thread ? [a.connectorId, a.threadKey, null] : [null, null, a.sender];
  const existing = (
    await client.query<{ id: string }>(
      `SELECT id FROM mail_rules WHERE category_id = $4 AND connector_id IS NOT DISTINCT FROM $1 AND thread_key IS NOT DISTINCT FROM $2
          AND sender IS NOT DISTINCT FROM $3`,
      [...key, categoryId],
    )
  ).rows[0];
  const id =
    existing?.id ??
    (
      await client.query<{ id: string }>(
        `INSERT INTO mail_rules (scope, connector_id, thread_key, sender, category_id) VALUES ($5, $1, $2, $3, $4) RETURNING id`,
        [...key, categoryId, scope],
      )
    ).rows[0]!.id;
  const mails = retroactive ? await fillCategory(client, a, categoryId, id) : 0;
  // Une règle qui existait déjà n'est pas « annulable » : l'annuler retirerait aussi ce qu'elle avait rangé avant.
  return { id, mails, undoable: !existing };
}

/** Pose la catégorie sur les mails de la portée, sans toucher un choix à la main ni ce qui y est déjà. */
async function fillCategory(client: Queryable, a: Anchor, categoryId: string, ruleId: string): Promise<number> {
  const result = await client.query(
    `INSERT INTO mail_categories (mail_item_id, category_id, source, validation, rule_id)
     SELECT m.item_id, $4, 'rule', 'validated', $5 FROM mail_messages m WHERE ${IN_SCOPE}
     ON CONFLICT (mail_item_id, category_id) DO UPDATE SET source = 'rule', validation = 'validated', rule_id = $5
       WHERE mail_categories.source <> 'manual' AND mail_categories.validation <> 'validated'`,
    [...scopeParams(a), categoryId, ruleId],
  );
  return result.rowCount ?? 0;
}

async function applyProject(client: Queryable, scope: RuleScope, a: Anchor, contextId: string, retroactive: boolean, actor: Actor) {
  const previous = await currentContext(client, scope, a);
  const id = randomUUID();
  // On n'annule qu'une règle récente : au-delà de 30 jours, le détail des projets d'avant n'est plus gardé.
  await client.query(`DELETE FROM mail_context_runs WHERE created_at < now() - interval '30 days'`);
  await client.query(
    `INSERT INTO mail_context_runs (id, scope, sender, connector_id, thread_key, context_id, previous_context_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, scope, a.sender, scope === "thread" ? a.connectorId : null, scope === "thread" ? a.threadKey : null, contextId, previous],
  );
  let mails = 0;
  if (retroactive) {
    const free = scope === "thread" ? "true" : FREE_CONTEXT("$3::text");
    const kept = await client.query(
      `INSERT INTO mail_context_run_items (run_id, mail_item_id, previous_context_id)
       SELECT $5, m.item_id, i.context_id FROM mail_messages m JOIN items i ON i.id = m.item_id
        WHERE ${IN_SCOPE} AND i.context_id IS DISTINCT FROM $4 AND ${free}`,
      [...scopeParams(a), contextId, id],
    );
    mails = kept.rowCount ?? 0;
  }
  if (scope === "thread") {
    await client.query(
      `INSERT INTO mail_rules (scope, connector_id, thread_key, context_id) VALUES ('thread', $1, $2, $3)
       ON CONFLICT (connector_id, thread_key) WHERE context_id IS NOT NULL DO UPDATE SET context_id = EXCLUDED.context_id`,
      [a.connectorId, a.threadKey, contextId],
    );
    await client.query(`UPDATE items i SET context_id = $2 FROM mail_context_run_items r WHERE r.run_id = $1 AND i.id = r.mail_item_id`, [
      id,
      contextId,
    ]);
  } else await setSenderContext(client, { sender: a.sender!, contextId }, actor, { retroactive });
  return { id, mails, undoable: true };
}

export const ruleUndoInput = z.strictObject({ kind: z.enum(["project", "category"]), id: z.uuid() });

/**
 * Annule une règle. Catégorie : la règle part avec ce qu'elle avait rangé. Projet : chaque mail qui porte encore le
 * projet de la règle retrouve celui d'avant, et la portée retrouve son ancienne règle ou n'en a plus.
 */
export async function undoRule(db: Queryable, input: z.input<typeof ruleUndoInput>, actor: Actor): Promise<{ mails: number }> {
  const data = ruleUndoInput.parse(input);
  if (data.kind === "category") return removeRule(db, { id: data.id }, actor, "undone");
  return withTransaction(db, async (client) => {
    const run = (
      await client.query<{
        scope: RuleScope;
        sender: string | null;
        connector_id: string | null;
        thread_key: string | null;
        context_id: string;
        previous_context_id: string | null;
      }>(
        `SELECT scope, sender, connector_id, thread_key, context_id, previous_context_id FROM mail_context_runs WHERE id = $1 FOR UPDATE`,
        [data.id],
      )
    ).rows[0];
    if (!run) throw new AppError("CONFLICT", "Ce classement ne peut plus être annulé.");
    const key = run.scope === "thread" ? [run.connector_id, run.thread_key] : [run.sender];
    const where =
      run.scope === "thread"
        ? "mail_rules WHERE connector_id = $1 AND thread_key = $2 AND context_id IS NOT NULL"
        : "mail_sender_contexts WHERE sender = $1";
    const now = (await client.query<{ context_id: string }>(`SELECT context_id FROM ${where}`, key)).rows[0];
    if (now?.context_id !== run.context_id)
      throw new AppError("CONFLICT", "Cette règle a changé depuis : modifie-la dans Réglages › Mails.");
    if (run.previous_context_id)
      await client.query(`UPDATE ${where.replace(" WHERE", ` SET context_id = $${key.length + 1} WHERE`)}`, [
        ...key,
        run.previous_context_id,
      ]);
    else await client.query(`DELETE FROM ${where}`, key);
    const restored = await client.query(
      `UPDATE items i SET context_id = r.previous_context_id FROM mail_context_run_items r
        WHERE r.run_id = $1 AND i.id = r.mail_item_id AND i.context_id = $2`,
      [data.id, run.context_id],
    );
    await client.query(`DELETE FROM mail_context_runs WHERE id = $1`, [data.id]);
    const mails = restored.rowCount ?? 0;
    await emitEvent(client, {
      type: "mail.rule_changed",
      actor,
      payload: { change: "undone", scope: run.scope, target: "project", mails },
    });
    await audit(client, { actor, action: "mail.rule_removed", details: { scope: run.scope, target: "project", mails } });
    return { mails };
  });
}

/** Retire une règle de catégorie, ou le projet d'un fil (ses mails gardent alors leur projet). */
export async function removeRule(
  db: Queryable,
  input: { id: string },
  actor: Actor,
  change: "removed" | "undone" = "removed",
): Promise<{ mails: number }> {
  return withTransaction(db, async (client) => {
    const rule = (
      await client.query<{ scope: RuleScope; category_id: string | null }>(
        `SELECT scope, category_id FROM mail_rules WHERE id = $1 FOR UPDATE`,
        [input.id],
      )
    ).rows[0];
    if (!rule) throw new AppError("NOT_FOUND", "Cette règle n'existe plus.");
    const held = (
      await client.query<{ id: string }>(`SELECT mail_item_id AS id FROM mail_categories WHERE rule_id = $1`, [input.id])
    ).rows.map((r) => r.id);
    await client.query(`DELETE FROM mail_rules WHERE id = $1`, [input.id]);
    // Une autre règle range peut-être les mêmes mails (l'adresse et son domaine) : elle les reprend.
    if (held.length)
      await client.query(
        `INSERT INTO mail_categories (mail_item_id, category_id, source, validation, rule_id)
         SELECT DISTINCT ON (m.item_id) m.item_id, r.category_id, 'rule', 'validated', r.id
           FROM mail_messages m JOIN mail_rules r ON r.category_id = $2 AND ${RULE_MATCHES}
          WHERE m.item_id = ANY($1) ORDER BY m.item_id, r.created_at
         ON CONFLICT DO NOTHING`,
        [held, rule.category_id],
      );
    const kind = rule.category_id ? ("category" as const) : ("project" as const);
    await emitEvent(client, { type: "mail.rule_changed", actor, payload: { change, scope: rule.scope, target: kind, mails: held.length } });
    await audit(client, { actor, action: "mail.rule_removed", details: { scope: rule.scope, target: kind, mails: held.length } });
    return { mails: held.length };
  });
}

const RULE_MATCHES = `((r.sender IS NULL AND r.connector_id = m.connector_id AND r.thread_key = coalesce(m.thread_id, m.provider_id))
                       OR (r.sender IS NOT NULL AND ${sentBy("r.sender")}))`;

/** Le projet qu'une règle donne à un mail : le fil d'abord, puis l'adresse, puis le domaine. */
export async function ruledContext(
  db: Queryable,
  mail: { connectorId: string; threadKey: string; address: string | null },
): Promise<string | null> {
  const thread = await db.query<{ context_id: string }>(
    `SELECT context_id FROM mail_rules WHERE connector_id = $1 AND thread_key = $2 AND context_id IS NOT NULL`,
    [mail.connectorId, mail.threadKey],
  );
  return thread.rows[0]?.context_id ?? senderContextFor(db, mail.address);
}

/** Les catégories que les règles donnent à un mail qui arrive. */
export async function applyIncomingRules(
  client: Queryable,
  mail: { itemId: string; connectorId: string; threadKey: string; address: string | null },
): Promise<void> {
  await client.query(
    `INSERT INTO mail_categories (mail_item_id, category_id, source, validation, rule_id)
     SELECT m.item_id, r.category_id, 'rule', 'validated', r.id FROM mail_messages m JOIN mail_rules r ON r.category_id IS NOT NULL AND ${RULE_MATCHES}
      WHERE m.item_id = $1
     ON CONFLICT DO NOTHING`,
    [mail.itemId],
  );
}

export type RuleRow = {
  id: string;
  scope: RuleScope;
  sender: string | null;
  subject: string | null;
  label: string;
  kind: "project" | "category";
  mails: number;
};

/** Les règles de Réglages › Mails : catégories des trois portées, et projets donnés à un fil. */
export async function listRules(db: Queryable): Promise<RuleRow[]> {
  return (
    await db.query<RuleRow>(
      `SELECT r.id, r.scope, r.sender, coalesce(c.label, x.label) AS label, CASE WHEN r.category_id IS NULL THEN 'project' ELSE 'category' END AS kind,
              (SELECT m.subject FROM mail_messages m WHERE m.connector_id = r.connector_id AND coalesce(m.thread_id, m.provider_id) = r.thread_key
                ORDER BY m.received_at DESC LIMIT 1) AS subject,
              (SELECT count(*)::int FROM mail_categories mc WHERE mc.rule_id = r.id) AS mails
         FROM mail_rules r LEFT JOIN communication_categories c ON c.id = r.category_id LEFT JOIN contexts x ON x.id = r.context_id
        ORDER BY r.scope DESC, r.sender, r.created_at DESC LIMIT 500`,
    )
  ).rows;
}
