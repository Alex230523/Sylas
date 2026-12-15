import { z } from "zod";
import { withTransaction, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { AppError } from "../lib/errors";
import { emitEvent } from "../lib/events/events";
import { DEFAULT_PRICES, type ModelPrice, type PriceGrid } from "./models";

/**
 * Prix des modèles en base (lot 13) : changer un prix se fait dans
 * Réglages › Budget, sans toucher au code. Une ligne absente retombe sur la
 * grille du code (DEFAULT_PRICES).
 */
type Row = {
  model: string;
  input_usd: string;
  output_usd: string;
  cache_write_usd: string;
  cache_read_usd: string;
  long_above: number | null;
  long_input_usd: string | null;
  long_output_usd: string | null;
  long_cache_write_usd: string | null;
  long_cache_read_usd: string | null;
  checked_on: string;
};

export type ModelPriceRow = ModelPrice & { model: string; checkedOn: string };

function toPrice(row: Row): ModelPriceRow {
  return {
    model: row.model,
    checkedOn: row.checked_on,
    base: {
      input: Number(row.input_usd),
      output: Number(row.output_usd),
      cacheWrite: Number(row.cache_write_usd),
      cacheRead: Number(row.cache_read_usd),
    },
    ...(row.long_above !== null
      ? {
          long: {
            above: row.long_above,
            price: {
              input: Number(row.long_input_usd),
              output: Number(row.long_output_usd),
              cacheWrite: Number(row.long_cache_write_usd),
              cacheRead: Number(row.long_cache_read_usd),
            },
          },
        }
      : {}),
  };
}

export async function listModelPrices(db: Queryable): Promise<ModelPriceRow[]> {
  const rows = (
    await db.query<Row>(
      `SELECT model, input_usd, output_usd, cache_write_usd, cache_read_usd, long_above, long_input_usd, long_output_usd,
              long_cache_write_usd, long_cache_read_usd, checked_on::text
         FROM ai_model_prices ORDER BY input_usd, model`,
    )
  ).rows;
  return rows.map(toPrice);
}

/** Grille à utiliser pour un appel : la base, complétée par la grille du code. */
export async function loadPriceGrid(db: Queryable): Promise<PriceGrid> {
  const grid: PriceGrid = { ...DEFAULT_PRICES };
  for (const row of await listModelPrices(db)) grid[row.model] = { base: row.base, ...(row.long ? { long: row.long } : {}) };
  return grid;
}

const price = z.coerce.number().min(0).max(1000);

export const modelPriceSchema = z.object({
  model: z
    .string()
    .trim()
    .regex(/^[a-z0-9.-]+$/, "identifiant de modèle attendu (ex. claude-haiku-5-5)")
    .max(80),
  inputUsd: price,
  outputUsd: price,
  cacheWriteUsd: price,
  cacheReadUsd: price,
  checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date attendue au format AAAA-MM-JJ"),
});

/** Met à jour les prix de base d'un modèle déjà connu (la grille « long » ne change pas ici). */
export async function updateModelPrice(
  db: Queryable,
  input: z.input<typeof modelPriceSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  const data = modelPriceSchema.parse(input);
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE ai_model_prices SET input_usd = $2, output_usd = $3, cache_write_usd = $4, cache_read_usd = $5, checked_on = $6
        WHERE model = $1`,
      [data.model, data.inputUsd, data.outputUsd, data.cacheWriteUsd, data.cacheReadUsd, data.checkedOn],
    );
    if (result.rowCount === 0) throw new AppError("NOT_FOUND", "modèle inconnu");
    await emitEvent(client, { type: "ai.prices_updated", actor, payload: { model: data.model } });
    await audit(client, { actor, action: "ai.prices_updated", target: data.model, details: { checkedOn: data.checkedOn }, ...meta });
  });
}
