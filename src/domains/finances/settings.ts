import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";

/**
 * Réglages des finances (une seule ligne, finance_settings) : classement par
 * Claude (ADR 0027) et intervalle de la synchro bancaire demandée à Actual.
 */
export type FinanceSettings = {
  /** Claude propose une catégorie aux transactions à classer (false : aucun appel). */
  aiClassify: boolean;
  /** Et l'applique seul quand il est sûr (seuil et plafond ci-dessous). */
  autoClassify: boolean;
  /** Confiance minimale (0,5 à 1) pour que Claude classe seul. */
  autoMinConfidence: number;
  /** Montant maximal (centimes, valeur absolue) qu'il classe seul. */
  autoMaxAmountCents: number;
  /** Synchro bancaire demandée toutes les N heures (0 : jamais). */
  bankSyncHours: number;
};

export async function getFinanceSettings(db: Queryable): Promise<FinanceSettings> {
  const row = (
    await db.query<{
      ai_classify: boolean;
      auto_classify: boolean;
      auto_min_confidence: string;
      auto_max_amount_cents: string;
      bank_sync_hours: number;
    }>(`SELECT ai_classify, auto_classify, auto_min_confidence::text, auto_max_amount_cents::text, bank_sync_hours FROM finance_settings`)
  ).rows[0];
  if (!row) return { aiClassify: true, autoClassify: true, autoMinConfidence: 0.9, autoMaxAmountCents: 50_000, bankSyncHours: 8 };
  return {
    aiClassify: row.ai_classify,
    autoClassify: row.auto_classify,
    autoMinConfidence: Number(row.auto_min_confidence),
    autoMaxAmountCents: Number(row.auto_max_amount_cents),
    bankSyncHours: row.bank_sync_hours,
  };
}

export const financeSettingsPatchSchema = z
  .object({
    aiClassify: z.boolean(),
    autoClassify: z.boolean(),
    autoMinConfidence: z.number().min(0.5).max(1),
    autoMaxAmountCents: z.number().int().min(0).max(100_000_000),
    bankSyncHours: z.number().int().min(0).max(48),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export async function updateFinanceSettings(
  db: Queryable,
  input: z.input<typeof financeSettingsPatchSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<FinanceSettings> {
  const data = financeSettingsPatchSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(
      `UPDATE finance_settings
          SET auto_classify = coalesce($1, auto_classify),
              auto_min_confidence = coalesce($2, auto_min_confidence),
              auto_max_amount_cents = coalesce($3, auto_max_amount_cents),
              bank_sync_hours = coalesce($4, bank_sync_hours),
              ai_classify = coalesce($5, ai_classify)`,
      [
        data.autoClassify ?? null,
        data.autoMinConfidence ?? null,
        data.autoMaxAmountCents ?? null,
        data.bankSyncHours ?? null,
        data.aiClassify ?? null,
      ],
    );
    // Réglage qui décide de ce que Claude écrit seul dans Actual : noté au journal d'audit.
    await audit(client, {
      actor,
      action: "finances.settings_changed",
      target: "finance_settings",
      details: { fields: Object.keys(data) },
      ...meta,
    });
  });
  return getFinanceSettings(db);
}
