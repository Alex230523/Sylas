import { z } from "zod";
import { aiReservedEur, aiSpentEur, effectiveAiCapEur, fixedCostsEur, readBudgetSettings, type BudgetSettings } from "../../ai/budget";
import { monthUsage, monthStart, nextMonthStart, type MonthUsage } from "../../ai/settings";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";

/**
 * Budget de SYLAS (lot 13, ADR 0044) : un plafond global en euros, strict,
 * qui couvre les coûts fixes (serveur, stockage, domaine, abonnements) ET
 * l'IA. Réglages › Budget montre où en est le mois et ce qu'il coûtera.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export const FIXED_COST_KINDS = ["hosting", "storage", "domain", "subscription", "other"] as const;
export type FixedCostKind = (typeof FIXED_COST_KINDS)[number];

export const FIXED_COST_KIND_LABELS: Record<FixedCostKind, string> = {
  hosting: "Hébergement",
  storage: "Stockage",
  domain: "Nom de domaine",
  subscription: "Abonnement",
  other: "Autre",
};

const euros = z.coerce.number().min(0).max(1000).multipleOf(0.01);

export const budgetSettingsPatchSchema = z
  .object({
    monthlyCapEur: euros.optional(),
    aiCapEur: euros.optional(),
    usdEurRate: z.coerce.number().gt(0).max(10).optional(),
    aiVatRate: z.coerce.number().min(0).max(1).optional(),
  })
  .refine((patch) => Object.values(patch).some((v) => v !== undefined), "rien à modifier");

export async function updateBudgetSettings(
  db: Queryable,
  patch: z.input<typeof budgetSettingsPatchSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<BudgetSettings> {
  const data = budgetSettingsPatchSchema.parse(patch);
  const fields = (["monthlyCapEur", "aiCapEur", "usdEurRate", "aiVatRate"] as const).filter((f) => data[f] !== undefined);
  return withTransaction(db, async (client) => {
    await client.query(
      `UPDATE budget_settings SET
         monthly_cap_eur = coalesce($1::numeric, monthly_cap_eur),
         ai_cap_eur = coalesce($2::numeric, ai_cap_eur),
         usd_eur_rate = coalesce($3::numeric, usd_eur_rate),
         ai_vat_rate = coalesce($4::numeric, ai_vat_rate)
       WHERE id`,
      [data.monthlyCapEur ?? null, data.aiCapEur ?? null, data.usdEurRate ?? null, data.aiVatRate ?? null],
    );
    await emitEvent(client, { type: "budget.settings_updated", actor, payload: { fields } });
    await audit(client, { actor, action: "budget.settings_updated", details: data, ...meta });
    return readBudgetSettings(client);
  });
}

export type FixedCost = { id: string; label: string; kind: FixedCostKind; monthlyEur: number; active: boolean };

export async function listFixedCosts(db: Queryable): Promise<FixedCost[]> {
  const rows = (
    await db.query<{ id: string; label: string; kind: FixedCostKind; monthly_eur: string; active: boolean }>(
      `SELECT id, label, kind, monthly_eur, active FROM budget_fixed_costs ORDER BY active DESC, monthly_eur DESC, label`,
    )
  ).rows;
  return rows.map((r) => ({ id: r.id, label: r.label, kind: r.kind, monthlyEur: Number(r.monthly_eur), active: r.active }));
}

export const fixedCostSchema = z.object({
  label: z.string().trim().min(1, "nom requis").max(80),
  kind: z.enum(FIXED_COST_KINDS),
  monthlyEur: euros,
});

export const fixedCostPatchSchema = fixedCostSchema
  .partial()
  .extend({ active: z.boolean().optional() })
  .refine((patch) => Object.values(patch).some((v) => v !== undefined), "rien à modifier");

export async function createFixedCost(
  db: Queryable,
  input: z.input<typeof fixedCostSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<string> {
  const data = fixedCostSchema.parse(input);
  return withTransaction(db, async (client) => {
    const id = (
      await client.query<{ id: string }>(`INSERT INTO budget_fixed_costs (label, kind, monthly_eur) VALUES ($1, $2, $3) RETURNING id`, [
        data.label,
        data.kind,
        data.monthlyEur,
      ])
    ).rows[0]!.id;
    await emitEvent(client, { type: "budget.fixed_cost_changed", actor, payload: { action: "created", kind: data.kind } });
    await audit(client, {
      actor,
      action: "budget.fixed_cost_changed",
      target: id,
      details: { action: "created", kind: data.kind },
      ...meta,
    });
    return id;
  });
}

export async function updateFixedCost(
  db: Queryable,
  id: string,
  patch: z.input<typeof fixedCostPatchSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const data = fixedCostPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ kind: FixedCostKind }>(
        `UPDATE budget_fixed_costs SET
           label = coalesce($2, label),
           kind = coalesce($3, kind),
           monthly_eur = coalesce($4::numeric, monthly_eur),
           active = coalesce($5, active)
         WHERE id = $1 RETURNING kind`,
        [id, data.label ?? null, data.kind ?? null, data.monthlyEur ?? null, data.active ?? null],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "coût fixe introuvable");
    await emitEvent(client, { type: "budget.fixed_cost_changed", actor, payload: { action: "updated", kind: row.kind } });
    await audit(client, {
      actor,
      action: "budget.fixed_cost_changed",
      target: id,
      details: { action: "updated", kind: row.kind },
      ...meta,
    });
  });
}

export async function deleteFixedCost(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (await client.query<{ kind: FixedCostKind }>(`DELETE FROM budget_fixed_costs WHERE id = $1 RETURNING kind`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "coût fixe introuvable");
    await emitEvent(client, { type: "budget.fixed_cost_changed", actor, payload: { action: "deleted", kind: row.kind } });
    await audit(client, {
      actor,
      action: "budget.fixed_cost_changed",
      target: id,
      details: { action: "deleted", kind: row.kind },
      ...meta,
    });
  });
}

/**
 * Projection de fin de mois : la dépense de l'IA au rythme observé depuis le
 * 1er, les coûts fixes en entier. Pure, pour être éprouvée sans base.
 */
export function forecastMonth(input: { fixedEur: number; aiSpentEur: number; aiCapEur: number; elapsedDays: number; monthDays: number }) {
  const elapsed = Math.min(Math.max(input.elapsedDays, 1), input.monthDays);
  const aiForecastEur = Math.min(input.aiCapEur, (input.aiSpentEur / elapsed) * input.monthDays);
  return {
    aiForecastEur: Math.round(aiForecastEur * 100) / 100,
    totalForecastEur: Math.round((input.fixedEur + aiForecastEur) * 100) / 100,
  };
}

export type MonthBudget = {
  settings: BudgetSettings;
  fixedCosts: FixedCost[];
  fixedEur: number;
  aiCapEur: number;
  aiSpentEur: number;
  aiReservedEur: number;
  /** Ce qui est déjà dépensé ou engagé ce mois-ci : coûts fixes + IA. */
  totalEur: number;
  aiForecastEur: number;
  totalForecastEur: number;
  /** Les coûts fixes à eux seuls dépassent le plafond global : l'IA est à l'arrêt. */
  fixedOverCap: boolean;
  usage: MonthUsage;
};

export async function monthBudget(db: Queryable, now = new Date()): Promise<MonthBudget> {
  const [settings, fixedCosts, fixedEur, spent, reserved, usage] = await Promise.all([
    readBudgetSettings(db),
    listFixedCosts(db),
    fixedCostsEur(db),
    aiSpentEur(db, now),
    aiReservedEur(db),
    monthUsage(db, now),
  ]);
  const aiCapEur = effectiveAiCapEur(settings, fixedEur);
  const start = monthStart(now).getTime();
  const end = nextMonthStart(now).getTime();
  const day = 86_400_000;
  const forecast = forecastMonth({
    fixedEur,
    aiSpentEur: spent,
    aiCapEur,
    elapsedDays: Math.ceil((now.getTime() - start) / day),
    monthDays: Math.round((end - start) / day),
  });
  return {
    settings,
    fixedCosts,
    fixedEur,
    aiCapEur,
    aiSpentEur: spent,
    aiReservedEur: reserved,
    totalEur: Math.round((fixedEur + spent) * 100) / 100,
    ...forecast,
    fixedOverCap: fixedEur > settings.monthlyCapEur,
    usage,
  };
}
