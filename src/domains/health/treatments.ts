import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem } from "../../lib/items/items";
import { isLocalDate, localDate } from "../../lib/time";
import { daysOfStock, treatmentItemTitle, UNIT_IDS, type TreatmentKind, type Unit } from "./format";
import { HEALTH_CONTEXT, open, seal } from "./secure";

/**
 * Compléments et médicaments (ADR 0024) : nom et consignes chiffrés,
 * posologie (dose, heures, jours), stock et seuil d'alerte.
 *
 * Le nom ne se lit qu'avec le trousseau, donc seulement dans la zone santé
 * (connexion récente) ; hors de cette zone, SYLAS ne montre que des nombres
 * (« 2 prises à 8 h ») — sauf pour un complément qu'Alex ne marque pas
 * « discret », dont le nom peut aller sur la liste de courses.
 */
export type Treatment = {
  id: string;
  kind: TreatmentKind;
  name: string;
  details: string | null;
  discreet: boolean;
  unit: Unit;
  dose: number;
  times: string[];
  weekdays: number[];
  startsOn: string;
  endsOn: string | null;
  stock: number | null;
  lowStockThreshold: number | null;
  active: boolean;
  lowStock: boolean;
  daysLeft: number | null;
};

export type TreatmentRow = {
  item_id: string;
  kind: TreatmentKind;
  name_enc: string;
  details_enc: string | null;
  discreet: boolean;
  unit: Unit;
  dose: string;
  times: string[];
  weekdays: number[];
  starts_on: string;
  ends_on: string | null;
  stock: string | null;
  low_stock_threshold: string | null;
  active: boolean;
};

export const TREATMENT_COLUMNS = `t.item_id, t.kind, t.name_enc, t.details_enc, t.discreet, t.unit, t.dose, t.times, t.weekdays,
  t.starts_on, t.ends_on, t.stock, t.low_stock_threshold, t.active`;

const num = (v: string | null) => (v === null ? null : Number(v));

export function toTreatment(keyring: Keyring, r: TreatmentRow): Treatment {
  const stock = num(r.stock);
  const threshold = num(r.low_stock_threshold);
  return {
    id: r.item_id,
    kind: r.kind,
    name: open(keyring, r.name_enc, HEALTH_CONTEXT.treatmentName(r.item_id))!,
    details: open(keyring, r.details_enc, HEALTH_CONTEXT.treatmentDetails(r.item_id)),
    discreet: r.discreet,
    unit: r.unit,
    dose: Number(r.dose),
    times: r.times,
    weekdays: r.weekdays,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    stock,
    lowStockThreshold: threshold,
    active: r.active,
    lowStock: stock !== null && threshold !== null && stock <= threshold,
    daysLeft: daysOfStock(stock, Number(r.dose), r.times, r.weekdays),
  };
}

export async function listTreatments(db: Queryable, keyring: Keyring, options: { includeInactive?: boolean } = {}): Promise<Treatment[]> {
  const rows = await db.query<TreatmentRow>(
    `SELECT ${TREATMENT_COLUMNS} FROM health_treatments t JOIN items i ON i.id = t.item_id
      WHERE i.archived_at IS NULL AND ($1 OR t.active)
      ORDER BY t.active DESC, t.kind, t.created_at`,
    [options.includeInactive ?? false],
  );
  return rows.rows
    .map((r) => toTreatment(keyring, r))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "fr"));
}

export async function getTreatment(db: Queryable, keyring: Keyring, id: string): Promise<Treatment | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (
    await db.query<TreatmentRow>(
      `SELECT ${TREATMENT_COLUMNS} FROM health_treatments t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL`,
      [id],
    )
  ).rows[0];
  return row ? toTreatment(keyring, row) : undefined;
}

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM");
const dateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const quantity = z.number().min(0).max(100_000);

const treatmentFieldsSchema = z.object({
  kind: z.enum(["supplement", "medication"]),
  name: z.string().trim().min(1).max(200),
  details: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
  discreet: z.boolean(),
  unit: z.enum(UNIT_IDS),
  dose: z.number().positive().max(1000),
  times: z.array(timeSchema).max(8),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  startsOn: dateSchema,
  endsOn: dateSchema.nullish(),
  stock: quantity.nullish(),
  lowStockThreshold: quantity.nullish(),
  active: z.boolean(),
});

export const treatmentInputSchema = treatmentFieldsSchema
  .partial({ discreet: true, unit: true, dose: true, times: true, weekdays: true, startsOn: true, active: true })
  .refine((t) => !t.endsOn || !t.startsOn || t.endsOn >= t.startsOn, "la fin doit être après le début");

export const treatmentPatchSchema = treatmentFieldsSchema.partial().refine((v) => Object.keys(v).length > 0, "rien à modifier");

export async function createTreatment(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof treatmentInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<Treatment> {
  const data = treatmentInputSchema.parse(input);
  // Un médicament est discret par défaut ; un complément, non (sauf choix contraire).
  const discreet = data.discreet ?? data.kind === "medication";
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      { kind: "health_record", title: treatmentItemTitle(data.name, discreet), contextId: "sante" },
      actor,
    );
    await client.query(
      `INSERT INTO health_treatments (item_id, kind, name_enc, details_enc, discreet, unit, dose, times, weekdays, starts_on, ends_on,
                                      stock, low_stock_threshold, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        item.id,
        data.kind,
        seal(keyring, data.name, HEALTH_CONTEXT.treatmentName(item.id)),
        seal(keyring, data.details, HEALTH_CONTEXT.treatmentDetails(item.id)),
        discreet,
        data.unit ?? "comprime",
        data.dose ?? 1,
        [...new Set(data.times ?? [])].sort(),
        [...new Set(data.weekdays ?? [])].sort(),
        data.startsOn ?? today,
        data.endsOn ?? null,
        data.stock ?? null,
        data.lowStockThreshold ?? null,
        data.active ?? true,
      ],
    );
    return (await getTreatment(client, keyring, item.id))!;
  });
}

export async function updateTreatment(
  db: Queryable,
  keyring: Keyring,
  id: string,
  patch: z.input<typeof treatmentPatchSchema>,
  actor: Actor,
): Promise<Treatment> {
  const data = treatmentPatchSchema.parse(patch);
  return withTransaction(db, async (client) => {
    const current = await getTreatment(client, keyring, id);
    if (!current) throw new AppError("NOT_FOUND");
    const next = { ...current, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) } as Treatment;
    if (next.endsOn && next.endsOn < next.startsOn) throw new AppError("INVALID_INPUT", "la fin doit être après le début");
    await client.query(
      `UPDATE health_treatments SET kind = $2, name_enc = $3, details_enc = $4, discreet = $5, unit = $6, dose = $7, times = $8,
              weekdays = $9, starts_on = $10, ends_on = $11, stock = $12, low_stock_threshold = $13, active = $14
        WHERE item_id = $1`,
      [
        id,
        next.kind,
        seal(keyring, next.name, HEALTH_CONTEXT.treatmentName(id)),
        seal(keyring, next.details, HEALTH_CONTEXT.treatmentDetails(id)),
        next.discreet,
        next.unit,
        next.dose,
        [...new Set(next.times)].sort(),
        [...new Set(next.weekdays)].sort(),
        next.startsOn,
        next.endsOn ?? null,
        next.stock ?? null,
        next.lowStockThreshold ?? null,
        next.active,
      ],
    );
    await endLowStockEpisode(client, id);
    const title = treatmentItemTitle(next.name, next.discreet);
    await client.query(`UPDATE items SET title = $2, updated_at = now() WHERE id = $1`, [id, title]);
    // Le journal ne dit que QUELS champs ont changé, jamais leur valeur.
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: Object.keys(data) } });
    return (await getTreatment(client, keyring, id))!;
  });
}

/**
 * Fin d'un épisode de stock bas : le stock est repassé au-dessus du seuil (ou
 * n'est plus suivi). La règle « Rappels de prise et stock » pourra de nouveau
 * prévenir à la prochaine baisse.
 */
export async function endLowStockEpisode(db: Queryable, id: string): Promise<void> {
  await db.query(
    `UPDATE health_treatments SET low_stock_handled_at = NULL
      WHERE item_id = $1 AND low_stock_handled_at IS NOT NULL
        AND (stock IS NULL OR low_stock_threshold IS NULL OR stock > low_stock_threshold)`,
    [id],
  );
}

/** Traitements dont le stock bas n'a pas encore été traité par la règle (sans nom : le trousseau n'est pas lu ici). */
export async function untreatedLowStock(db: Queryable): Promise<string[]> {
  const rows = await db.query<{ item_id: string }>(
    `SELECT t.item_id FROM health_treatments t JOIN items i ON i.id = t.item_id
      WHERE i.archived_at IS NULL AND t.active AND t.low_stock_handled_at IS NULL
        AND t.stock IS NOT NULL AND t.low_stock_threshold IS NOT NULL AND t.stock <= t.low_stock_threshold
      ORDER BY t.created_at`,
  );
  return rows.rows.map((r) => r.item_id);
}

/** La règle a traité ce stock bas (tâche, ligne de courses) : plus rien jusqu'au prochain épisode. */
export async function markLowStockHandled(db: Queryable, id: string): Promise<void> {
  await db.query(`UPDATE health_treatments SET low_stock_handled_at = now() WHERE item_id = $1`, [id]);
}

export const restockSchema = z.object({ quantity: z.number().positive().max(100_000) });

/** « J'ai racheté » : ajoute au stock (et le stock bas disparaît s'il repasse au-dessus du seuil). */
export async function restockTreatment(db: Queryable, id: string, input: z.input<typeof restockSchema>, actor: Actor): Promise<void> {
  const { quantity: amount } = restockSchema.parse(input);
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE health_treatments SET stock = coalesce(stock, 0) + $2 WHERE item_id = $1`, [id, amount]);
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await endLowStockEpisode(client, id);
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: ["stock"] } });
  });
}

/** Supprime un traitement (élément archivé ; l'historique des prises reste, chiffré). */
export async function deleteTreatment(
  db: Queryable,
  id: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const found = await client.query(`UPDATE health_treatments SET active = false WHERE item_id = $1`, [id]);
    if (!found.rowCount) throw new AppError("NOT_FOUND");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "health.record_deleted", target: id, details: { kind: "treatment" }, ...meta });
  });
}
