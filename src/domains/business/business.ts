import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { notificationExists, notify } from "../../lib/notifications/notifications";
import { isLocalDate } from "../../lib/time";
import { FUNDING_STAGES, type FundingStage } from "./club-ledger";
import {
  ALLOWANCE_KINDS,
  ALLOWANCE_LABELS,
  PAYOUT_KINDS,
  crossedThreshold,
  type AllowanceCap,
  type AllowanceKind,
  type PayoutKind,
} from "./format";

/**
 * Fenêtres des projets (lot 14B) : défraiements d'Alex et leurs plafonds,
 * sponsors et subsides d'un projet, versements d'une société, historique des
 * indicateurs du méga hub. Les événements et le journal d'audit ne portent
 * jamais un montant ni un nom : seulement la nature de ce qui a changé.
 */
const localDateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");

type Meta = { ipAddress?: string | null; userAgent?: string | null };

const euros = (max: number) => z.coerce.number().gt(0).max(max).multipleOf(0.01);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullish();

// ── Plafonds et défraiements ───────────────────────────────────────────────

export async function listAllowanceCaps(db: Queryable): Promise<AllowanceCap[]> {
  const rows = await db.query<{
    year: number;
    kind: AllowanceKind;
    yearly_cap_eur: string;
    daily_cap_eur: string | null;
    source: string;
    warn_ratio: string;
    critical_ratio: string;
  }>(`SELECT year, kind, yearly_cap_eur, daily_cap_eur, source, warn_ratio, critical_ratio FROM allowance_caps ORDER BY year DESC, kind`);
  return rows.rows.map((r) => ({
    year: r.year,
    kind: r.kind,
    yearlyCapEur: Number(r.yearly_cap_eur),
    dailyCapEur: r.daily_cap_eur === null ? null : Number(r.daily_cap_eur),
    source: r.source,
    warnRatio: Number(r.warn_ratio),
    criticalRatio: Number(r.critical_ratio),
  }));
}

export const allowanceCapSchema = z
  .object({
    year: z.coerce.number().int().min(2020).max(2100),
    kind: z.enum(ALLOWANCE_KINDS),
    yearlyCapEur: euros(100_000),
    dailyCapEur: euros(10_000).nullish(),
    source: text(200),
    // Plan unique 31 : les seuils d'alerte, en part du plafond (0,8 pour 80 %). Absents, ils ne changent pas.
    warnRatio: z.coerce.number().min(0.5).max(0.99).multipleOf(0.01).optional(),
    criticalRatio: z.coerce.number().min(0.5).max(1).multipleOf(0.01).optional(),
  })
  .refine((v) => v.warnRatio === undefined || v.criticalRatio === undefined || v.warnRatio < v.criticalRatio, {
    message: "Le premier seuil doit être plus bas que le second.",
    path: ["criticalRatio"],
  });

/** Le plafond d'une année (nouveau ou corrigé) : la loi l'indexe chaque 1er janvier. */
export async function saveAllowanceCap(
  db: Queryable,
  input: z.input<typeof allowanceCapSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const data = allowanceCapSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client
      .query(
        `INSERT INTO allowance_caps (year, kind, yearly_cap_eur, daily_cap_eur, source, warn_ratio, critical_ratio)
       VALUES ($1, $2, $3, $4, $5, coalesce($6, 0.8), coalesce($7, 0.95))
       ON CONFLICT (year, kind) DO UPDATE SET yearly_cap_eur = EXCLUDED.yearly_cap_eur, daily_cap_eur = EXCLUDED.daily_cap_eur,
         source = EXCLUDED.source,
         warn_ratio = coalesce($6, allowance_caps.warn_ratio), critical_ratio = coalesce($7, allowance_caps.critical_ratio)`,
        [
          data.year,
          data.kind,
          data.yearlyCapEur,
          data.dailyCapEur ?? null,
          data.source,
          data.warnRatio ?? null,
          data.criticalRatio ?? null,
        ],
      )
      .catch((error: { code?: string }) => {
        // Un seul seuil changé peut passer au-dessus de l'autre (contrainte de la table) : message clair plutôt qu'une erreur 500.
        if (error.code === "23514") throw new AppError("INVALID_INPUT", "Le premier seuil doit être plus bas que le second.");
        throw error;
      });
    await emitEvent(client, { type: "business.allowance_cap_saved", actor, payload: { kind: data.kind, year: data.year } });
    await audit(client, { actor, action: "business.allowance_cap_saved", details: { kind: data.kind, year: data.year }, ...meta });
  });
}

export type Allowance = { id: string; kind: AllowanceKind; day: string; amountEur: number; contextId: string | null; note: string | null };

export async function listAllowances(db: Queryable, options: { from?: string } = {}): Promise<Allowance[]> {
  const rows = await db.query<{
    id: string;
    kind: AllowanceKind;
    day: string;
    amount_eur: string;
    context_id: string | null;
    note: string | null;
  }>(
    `SELECT id, kind, day::text AS day, amount_eur, context_id, note FROM allowances
      WHERE $1::date IS NULL OR day >= $1::date ORDER BY day DESC`,
    [options.from ?? null],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    day: r.day,
    amountEur: Number(r.amount_eur),
    contextId: r.context_id,
    note: r.note,
  }));
}

/** Total par année et par régime (les années précédentes de la fenêtre). */
export async function allowanceTotals(db: Queryable): Promise<{ year: number; kind: AllowanceKind; totalEur: number; days: number }[]> {
  const rows = await db.query<{ year: number; kind: AllowanceKind; total: string; days: number }>(
    `SELECT extract(year FROM day)::int AS year, kind, sum(amount_eur) AS total, count(*)::int AS days
       FROM allowances GROUP BY 1, 2 ORDER BY 1`,
  );
  return rows.rows.map((r) => ({ year: r.year, kind: r.kind, totalEur: Number(r.total), days: r.days }));
}

export const allowanceSchema = z.object({
  kind: z.enum(ALLOWANCE_KINDS),
  day: localDateSchema,
  amountEur: euros(1000),
  contextId: slug.nullish(),
  note: optionalText(200),
});

/**
 * Note une journée défrayée. Au passage de 80 % puis de 95 % du plafond de
 * l'année, une alerte part (une seule fois par seuil) : c'est le rappel
 * qu'Alex a demandé, lié à ses finances.
 */
export async function createAllowance(
  db: Queryable,
  input: z.input<typeof allowanceSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<string> {
  const data = allowanceSchema.parse(input);
  const year = Number(data.day.slice(0, 4));
  return withTransaction(db, async (client) => {
    const before = Number(
      (
        await client.query<{ total: string }>(
          `SELECT coalesce(sum(amount_eur), 0) AS total FROM allowances WHERE kind = $1 AND extract(year FROM day) = $2`,
          [data.kind, year],
        )
      ).rows[0]!.total,
    );
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO allowances (kind, day, amount_eur, context_id, note) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (kind, day) DO NOTHING RETURNING id`,
      [data.kind, data.day, data.amountEur, data.contextId ?? null, data.note ?? null],
    );
    const id = inserted.rows[0]?.id;
    if (!id) throw new AppError("CONFLICT", "cette journée est déjà défrayée pour ce régime");
    await emitEvent(client, { type: "business.allowance_changed", actor, payload: { action: "created", kind: data.kind } });
    await audit(client, {
      actor,
      action: "business.allowance_changed",
      target: id,
      details: { action: "created", kind: data.kind },
      ...meta,
    });

    const cap = (
      await client.query<{ yearly_cap_eur: string; warn_ratio: string; critical_ratio: string }>(
        `SELECT yearly_cap_eur, warn_ratio, critical_ratio FROM allowance_caps WHERE year = $1 AND kind = $2`,
        [year, data.kind],
      )
    ).rows[0];
    const thresholds = cap ? [Number(cap.warn_ratio), Number(cap.critical_ratio)] : [];
    const threshold = cap ? crossedThreshold(Number(cap.yearly_cap_eur), before, before + data.amountEur, thresholds) : null;
    const key = `allowance-${year}-${data.kind}-${threshold}`;
    if (threshold !== null && !(await notificationExists(client, key))) {
      await notify(client, {
        level: threshold >= thresholds[1]! ? "critical" : "warning",
        title: `${ALLOWANCE_LABELS[data.kind]} : ${Math.round(threshold * 100)} % du plafond ${year}`,
        body: "Vérifie ce qu'il reste avant la prochaine journée défrayée.",
        href: "/projets/tigerstorm#defraiements",
        source: "business",
        dedupeKey: key,
      });
    }
    return id;
  });
}

export async function deleteAllowance(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (await client.query<{ kind: AllowanceKind }>(`DELETE FROM allowances WHERE id = $1 RETURNING kind`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "journée introuvable");
    await emitEvent(client, { type: "business.allowance_changed", actor, payload: { action: "deleted", kind: row.kind } });
    await audit(client, {
      actor,
      action: "business.allowance_changed",
      target: id,
      details: { action: "deleted", kind: row.kind },
      ...meta,
    });
  });
}

// ── Sponsors et subsides ───────────────────────────────────────────────────

export const FUNDING_KINDS = ["sponsor", "subsidy"] as const;
export type FundingKind = (typeof FUNDING_KINDS)[number];

export type Funding = {
  id: string;
  contextId: string;
  kind: FundingKind;
  name: string;
  /** Plan unique 32 : promis ou accordé ; le montant peut manquer pour une promesse. */
  stage: FundingStage;
  amountEur: number | null;
  perYear: boolean;
  payment: string | null;
  nextStep: string | null;
  nextOn: string | null;
  since: string | null;
  endsOn: string | null;
  conditions: string | null;
  notes: string | null;
  contactItemId: string | null;
  contactName: string | null;
  /** Plan unique 32 : rapport à rendre, renouvellement. */
  reportOn: string | null;
  renewalOn: string | null;
};

export async function listFunding(db: Queryable, contextId: string): Promise<Funding[]> {
  const rows = await db.query<{
    id: string;
    context_id: string;
    kind: FundingKind;
    name: string;
    stage: FundingStage;
    amount_eur: string | null;
    per_year: boolean;
    payment: string | null;
    next_step: string | null;
    next_on: string | null;
    since: string | null;
    ends_on: string | null;
    conditions: string | null;
    notes: string | null;
    contact_item_id: string | null;
    contact_name: string | null;
    report_on: string | null;
    renewal_on: string | null;
  }>(
    `SELECT f.id, f.context_id, f.kind, f.name, f.stage, f.amount_eur, f.per_year, f.payment, f.next_step, f.next_on::text AS next_on,
            f.since::text AS since, f.ends_on::text AS ends_on, f.conditions, f.notes, f.contact_item_id, i.title AS contact_name,
            f.report_on::text AS report_on, f.renewal_on::text AS renewal_on
       FROM project_funding f LEFT JOIN items i ON i.id = f.contact_item_id AND i.archived_at IS NULL
      WHERE f.context_id = $1 AND f.archived_at IS NULL
      ORDER BY f.kind, f.amount_eur DESC NULLS LAST, f.name`,
    [contextId],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    contextId: r.context_id,
    kind: r.kind,
    name: r.name,
    stage: r.stage,
    amountEur: r.amount_eur === null ? null : Number(r.amount_eur),
    perYear: r.per_year,
    payment: r.payment,
    nextStep: r.next_step,
    nextOn: r.next_on,
    since: r.since,
    endsOn: r.ends_on,
    conditions: r.conditions,
    notes: r.notes,
    contactItemId: r.contact_item_id,
    contactName: r.contact_name,
    reportOn: r.report_on,
    renewalOn: r.renewal_on,
  }));
}

const fundingFields = {
  name: text(120),
  // Plan unique 32 : une promesse peut ne pas avoir de montant encore.
  amountEur: z.coerce.number().min(0).max(10_000_000).multipleOf(0.01).nullable(),
  stage: z.enum(FUNDING_STAGES),
  reportOn: localDateSchema.nullish(),
  renewalOn: localDateSchema.nullish(),
  perYear: z.boolean(),
  payment: optionalText(120),
  nextStep: optionalText(200),
  nextOn: localDateSchema.nullish(),
  since: localDateSchema.nullish(),
  endsOn: localDateSchema.nullish(),
  conditions: optionalText(1000),
  notes: optionalText(2000),
  contactItemId: z.uuid().nullish(),
};

export const fundingSchema = z.object({
  contextId: slug,
  kind: z.enum(FUNDING_KINDS),
  ...fundingFields,
  perYear: z.boolean().default(false),
  stage: z.enum(FUNDING_STAGES).default("granted"),
});
// Sans valeur par défaut : une modification partielle ne doit pas remettre « par an » à faux.
export const fundingPatchSchema = z
  .object(fundingFields)
  .partial()
  .refine((p) => Object.values(p).some((v) => v !== undefined), "rien à modifier");

export async function createFunding(db: Queryable, input: z.input<typeof fundingSchema>, actor: Actor, meta: Meta = {}): Promise<string> {
  const d = fundingSchema.parse(input);
  return withTransaction(db, async (client) => {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO project_funding (context_id, kind, name, amount_eur, per_year, payment, next_step, next_on, since, ends_on,
           conditions, notes, contact_item_id, stage, report_on, renewal_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
        [
          d.contextId,
          d.kind,
          d.name,
          d.amountEur,
          d.perYear,
          d.payment ?? null,
          d.nextStep ?? null,
          d.nextOn ?? null,
          d.since ?? null,
          d.endsOn ?? null,
          d.conditions ?? null,
          d.notes ?? null,
          d.contactItemId ?? null,
          d.stage,
          d.reportOn ?? null,
          d.renewalOn ?? null,
        ],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "business.funding_changed", actor, payload: { action: "created", kind: d.kind } });
    await audit(client, { actor, action: "business.funding_changed", target: id, details: { action: "created", kind: d.kind }, ...meta });
    return id;
  });
}

const FUNDING_COLUMNS: Record<keyof typeof fundingFields, string> = {
  name: "name",
  amountEur: "amount_eur",
  perYear: "per_year",
  payment: "payment",
  nextStep: "next_step",
  nextOn: "next_on",
  since: "since",
  endsOn: "ends_on",
  conditions: "conditions",
  notes: "notes",
  contactItemId: "contact_item_id",
  stage: "stage",
  reportOn: "report_on",
  renewalOn: "renewal_on",
};

export async function updateFunding(
  db: Queryable,
  id: string,
  patch: z.input<typeof fundingPatchSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const data = fundingPatchSchema.parse(patch);
  const entries = (Object.keys(FUNDING_COLUMNS) as (keyof typeof fundingFields)[]).filter((k) => data[k] !== undefined);
  await withTransaction(db, async (client) => {
    // Les colonnes viennent de la table ci-dessus, jamais de la requête : seules les valeurs sont des paramètres.
    const sets = entries.map((k, i) => `${FUNDING_COLUMNS[k]} = $${i + 2}`);
    const row = (
      await client.query<{ kind: FundingKind }>(
        `UPDATE project_funding SET ${sets.join(", ")} WHERE id = $1 AND archived_at IS NULL RETURNING kind`,
        [id, ...entries.map((k) => data[k] ?? null)],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "financement introuvable");
    await emitEvent(client, { type: "business.funding_changed", actor, payload: { action: "updated", kind: row.kind } });
    await audit(client, { actor, action: "business.funding_changed", target: id, details: { action: "updated", kind: row.kind }, ...meta });
  });
}

/** Un sponsor qui s'arrête ou un subside clos sort de la liste ; la ligne reste (historique du club). */
export async function archiveFunding(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ kind: FundingKind }>(
        `UPDATE project_funding SET archived_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING kind`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "financement introuvable");
    await emitEvent(client, { type: "business.funding_changed", actor, payload: { action: "archived", kind: row.kind } });
    await audit(client, {
      actor,
      action: "business.funding_changed",
      target: id,
      details: { action: "archived", kind: row.kind },
      ...meta,
    });
  });
}

// ── Versements d'une société ───────────────────────────────────────────────

export type PayoutRow = {
  id: string;
  contextId: string;
  kind: PayoutKind;
  paidOn: string;
  grossEur: number;
  /** Null : précompte pas encore connu (plan unique 34). */
  withholdingRate: number | null;
  note: string | null;
};

export async function listPayouts(db: Queryable, contextId: string): Promise<PayoutRow[]> {
  const rows = await db.query<{
    id: string;
    context_id: string;
    kind: PayoutKind;
    paid_on: string;
    gross_eur: string;
    withholding_rate: string | null;
    note: string | null;
  }>(
    `SELECT id, context_id, kind, paid_on::text AS paid_on, gross_eur, withholding_rate, note
       FROM income_payouts WHERE context_id = $1 ORDER BY paid_on DESC, created_at DESC`,
    [contextId],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    contextId: r.context_id,
    kind: r.kind,
    paidOn: r.paid_on,
    grossEur: Number(r.gross_eur),
    withholdingRate: r.withholding_rate === null ? null : Number(r.withholding_rate),
    note: r.note,
  }));
}

export const payoutSchema = z.object({
  contextId: slug,
  kind: z.enum(PAYOUT_KINDS),
  paidOn: localDateSchema,
  grossEur: euros(10_000_000),
  // Null : « pas encore connu ». Jamais un taux deviné (plan unique 34).
  withholdingRate: z.number().min(0).max(1).nullable(),
  note: optionalText(200),
});

export async function createPayout(db: Queryable, input: z.input<typeof payoutSchema>, actor: Actor, meta: Meta = {}): Promise<string> {
  const d = payoutSchema.parse(input);
  return withTransaction(db, async (client) => {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO income_payouts (context_id, kind, paid_on, gross_eur, withholding_rate, note) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [d.contextId, d.kind, d.paidOn, d.grossEur, d.withholdingRate, d.note ?? null],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "business.payout_changed", actor, payload: { action: "created", kind: d.kind } });
    await audit(client, { actor, action: "business.payout_changed", target: id, details: { action: "created", kind: d.kind }, ...meta });
    return id;
  });
}

export async function deletePayout(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (await client.query<{ kind: PayoutKind }>(`DELETE FROM income_payouts WHERE id = $1 RETURNING kind`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "versement introuvable");
    await emitEvent(client, { type: "business.payout_changed", actor, payload: { action: "deleted", kind: row.kind } });
    await audit(client, { actor, action: "business.payout_changed", target: id, details: { action: "deleted", kind: row.kind }, ...meta });
  });
}

// ── Historique des indicateurs du méga hub ─────────────────────────────────

/** Les valeurs quotidiennes des indicateurs des applications données, depuis `from`. */
export async function metricHistory(
  db: Queryable,
  connectorIds: readonly string[],
  from: string,
): Promise<Map<string, { day: string; value: number }[]>> {
  const out = new Map<string, { day: string; value: number }[]>();
  if (!connectorIds.length) return out;
  const rows = await db.query<{ connector_id: string; key: string; day: string; value: string }>(
    `SELECT connector_id, key, day::text AS day, value::text AS value FROM hub_metric_snapshots
      WHERE connector_id = ANY($1::text[]) AND day >= $2 ORDER BY day`,
    [connectorIds, from],
  );
  for (const r of rows.rows) {
    const id = `${r.connector_id}:${r.key}`;
    const list = out.get(id) ?? [];
    list.push({ day: r.day, value: Number(r.value) });
    out.set(id, list);
  }
  return out;
}
